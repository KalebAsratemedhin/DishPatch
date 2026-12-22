import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import { HEADERS } from '@dishpatch/contracts';
import { signedIn, signedOut, type AuthState } from '../auth-slice';
import { API_BASE, REFRESH_PATH, refreshSession } from '../session';

type ApiBaseQuery = BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>;

/** Same-origin /api (proxied to the gateway by the Next.js server). */
const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_BASE,
  credentials: 'same-origin',
  prepareHeaders: (headers, { getState }) => {
    const { accessToken, organizationId } = (getState() as { auth: AuthState }).auth;
    if (accessToken && !headers.has('authorization')) {
      headers.set('authorization', `Bearer ${accessToken}`);
    }
    if (organizationId && !headers.has(HEADERS.organizationId)) {
      headers.set(HEADERS.organizationId, organizationId);
    }
    return headers;
  },
});

/** On a 401, refreshes the access token once (shared by concurrent requests) and retries. */
const baseQueryWithReauth: ApiBaseQuery = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  const url = typeof args === 'string' ? args : args.url;
  const hadToken = Boolean((api.getState() as { auth: AuthState }).auth.accessToken);

  if (result.error?.status === 401 && hadToken && url !== REFRESH_PATH) {
    const refreshed = await refreshSession();
    if (refreshed.kind === 'signed-in') {
      api.dispatch(signedIn(refreshed.data));
      result = await rawBaseQuery(args, api, extraOptions);
    } else if (refreshed.kind === 'signed-out') {
      api.dispatch(signedOut());
    }
  }
  return result;
};

export const TAGS = [
  'Me',
  'Organizations',
  'Branches',
  'Members',
  'Invitations',
  'ApiKeys',
  'Catalog',
  'MenuStates',
  'PublicMenu',
  'Orders',
  'OrderSettings',
  'Couriers',
  'Shifts',
  'Zones',
  'ShiftTemplates',
  'CourierSelf',
  'CourierWork',
  'Dispatch',
  'DispatchSettings',
  'Notifications',
  'NotificationSettings',
  'CustomerMessages',
  'Billing',
] as const;

/**
 * Root API slice. Each backend domain adds its endpoints with
 * `baseApi.injectEndpoints(...)` in its own file (identityApi, organizationApi, …).
 */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: TAGS,
  endpoints: () => ({}),
});
