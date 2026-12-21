import type {
  CustomerAuthResponse,
  CustomerOrder,
  CustomerOrderPage,
  CustomerProfile,
  CustomerRegisterBody,
  LoginBody,
  PlacedOrder,
  PublicMenu,
  PublicOrderBody,
  RestaurantSearchQuery,
  RestaurantSearchResult,
  UpdateCustomerBody,
} from '@dishpatch/contracts';
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import {
  profileUpdated,
  refreshSession,
  rememberSession,
  signedIn,
  signedOut,
  type SessionState,
} from './session';

const raw = fetchBaseQuery({
  baseUrl: '/api',
  credentials: 'same-origin',
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as { session: SessionState }).session.accessToken;
    if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`);
    return headers;
  },
});

/** On a 401 with a session, refreshes the access token once and retries. */
const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extra,
) => {
  let result = await raw(args, api, extra);
  const hadToken = Boolean((api.getState() as { session: SessionState }).session.accessToken);
  if (result.error?.status === 401 && hadToken) {
    const refreshed = await refreshSession();
    if (refreshed) {
      api.dispatch(signedIn(refreshed));
      result = await raw(args, api, extra);
    } else {
      rememberSession(false);
      api.dispatch(signedOut());
    }
  }
  return result;
};

/** Everything the storefront asks of Dishpatch, through this app's /api proxy. */
export const storefrontApi = createApi({
  reducerPath: 'storefrontApi',
  baseQuery,
  tagTypes: ['CustomerOrders', 'Profile'],
  endpoints: (build) => ({
    searchRestaurants: build.query<RestaurantSearchResult, RestaurantSearchQuery>({
      query: (params) => ({ url: '/merchant/public/restaurants', params }),
    }),
    getMenu: build.query<PublicMenu, string>({
      query: (branchId) => `/merchant/public/branches/${branchId}/menu`,
    }),
    placeOrder: build.mutation<
      PlacedOrder,
      PublicOrderBody & { branchId: string; idempotencyKey: string }
    >({
      query: ({ branchId, idempotencyKey, ...body }) => ({
        url: `/order/public/branches/${branchId}/orders`,
        method: 'POST',
        body,
        headers: { 'idempotency-key': idempotencyKey },
      }),
      invalidatesTags: ['CustomerOrders'],
    }),

    signUp: build.mutation<CustomerAuthResponse, CustomerRegisterBody>({
      query: (body) => ({ url: '/identity/customer/auth/register', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        rememberSession(true);
        dispatch(signedIn(data));
      },
    }),
    signIn: build.mutation<CustomerAuthResponse, LoginBody>({
      query: (body) => ({ url: '/identity/customer/auth/login', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        rememberSession(true);
        dispatch(signedIn(data));
      },
    }),
    signOut: build.mutation<void, void>({
      query: () => ({ url: '/identity/customer/auth/logout', method: 'POST' }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        // Signed out locally whatever the server says.
        await queryFulfilled.catch(() => undefined);
        rememberSession(false);
        dispatch(signedOut());
        dispatch(storefrontApi.util.resetApiState());
      },
    }),
    updateProfile: build.mutation<CustomerProfile, UpdateCustomerBody>({
      query: (body) => ({ url: '/identity/customer/me', method: 'PATCH', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(profileUpdated(data));
      },
    }),

    myOrders: build.query<CustomerOrderPage, { cursor?: string }>({
      query: (params) => ({ url: '/order/customer/orders', params }),
      providesTags: ['CustomerOrders'],
    }),
    myOrder: build.query<CustomerOrder, string>({
      query: (id) => `/order/customer/orders/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'CustomerOrders', id }],
    }),
  }),
});

export const {
  useSearchRestaurantsQuery,
  useGetMenuQuery,
  usePlaceOrderMutation,
  useSignUpMutation,
  useSignInMutation,
  useSignOutMutation,
  useUpdateProfileMutation,
  useMyOrdersQuery,
  useMyOrderQuery,
} = storefrontApi;
