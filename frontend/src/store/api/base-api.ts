import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import { getRuntimeConfig } from '@/lib/runtime-config';
import { loggedOut, tokenReceived, type AuthState } from '../auth-slice';

/** Identity endpoint that exchanges the refresh cookie for a new access token (Phase 1). */
export const REFRESH_PATH = '/api/identity/auth/refresh';

type ApiBaseQuery = BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>;

const rawBaseQuery: ApiBaseQuery = async (args, api, extraOptions) => {
  const { apiUrl } = await getRuntimeConfig();
  return fetchBaseQuery({
    baseUrl: apiUrl,
    credentials: 'include',
    prepareHeaders: (headers, { getState }) => {
      const token = (getState() as { auth: AuthState }).auth.accessToken;
      if (token) headers.set('authorization', `Bearer ${token}`);
      return headers;
    },
  })(args, api, extraOptions);
};

// One refresh at a time: concurrent 401s wait for the same refresh.
let refreshing: Promise<boolean> | null = null;

const baseQueryWithReauth: ApiBaseQuery = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  const url = typeof args === 'string' ? args : args.url;

  if (result.error?.status === 401 && url !== REFRESH_PATH) {
    refreshing ??= (async () => {
      const refresh = await rawBaseQuery({ url: REFRESH_PATH, method: 'POST' }, api, extraOptions);
      const accessToken = (refresh.data as { accessToken?: unknown } | undefined)?.accessToken;
      if (typeof accessToken === 'string') {
        api.dispatch(tokenReceived(accessToken));
        return true;
      }
      api.dispatch(loggedOut());
      return false;
    })().finally(() => {
      refreshing = null;
    });

    if (await refreshing) result = await rawBaseQuery(args, api, extraOptions);
  }
  return result;
};

/**
 * Root API slice. Each backend domain adds its endpoints with
 * `baseApi.injectEndpoints(...)` in its own file (ordersApi, catalogApi, …).
 */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [],
  endpoints: () => ({}),
});
