import type {
  GeocodeResult,
  GeoPoint,
  ChangeCustomerEmailBody,
  ChangeCustomerPasswordBody,
  CustomerAddress,
  CustomerAddressBody,
  CustomerAuthResponse,
  DeliveryQuote,
  DeliveryQuoteBody,
  OrderPayment,
  OrderReview,
  PaymentOptions,
  RestaurantRatings,
  RestaurantReviews,
  RestaurantReviewsQuery,
  CustomerReviewBody,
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
  tagTypes: ['CustomerOrders', 'Addresses', 'Reviews'],
  endpoints: (build) => ({
    searchRestaurants: build.query<RestaurantSearchResult, RestaurantSearchQuery>({
      query: (params) => ({ url: '/merchant/public/restaurants', params }),
    }),
    getMenu: build.query<PublicMenu, string>({
      query: (branchId) => `/merchant/public/branches/${branchId}/menu`,
    }),
    // Address search and pin-to-address (public; limited per visitor). Search runs on Enter or
    // the button only: the shared OpenStreetMap geocoder doesn't allow search-as-you-type.
    searchAddress: build.query<GeocodeResult[], string>({
      query: (q) => ({ url: '/merchant/public/geocoding/search', params: { q } }),
      keepUnusedDataFor: 600,
    }),
    reverseGeocode: build.query<GeocodeResult, GeoPoint>({
      query: ({ lat, lng }) => ({
        url: '/merchant/public/geocoding/reverse',
        params: { lat: lat.toFixed(5), lng: lng.toFixed(5) },
      }),
      keepUnusedDataFor: 600,
    }),
    paymentOptions: build.query<PaymentOptions, string>({
      query: (branchId) => `/order/public/branches/${branchId}/payment-options`,
    }),
    deliveryQuote: build.query<DeliveryQuote, DeliveryQuoteBody & { branchId: string }>({
      query: ({ branchId, ...body }) => ({
        url: `/order/public/branches/${branchId}/delivery-quote`,
        method: 'POST',
        body,
      }),
    }),
    orderPayment: build.query<OrderPayment, string>({
      query: (token) => `/order/public/payments/${encodeURIComponent(token)}`,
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
        dispatch(signedOut({ byUser: true }));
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

    changeEmail: build.mutation<CustomerProfile, ChangeCustomerEmailBody>({
      query: (body) => ({ url: '/identity/customer/me/email', method: 'PUT', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(profileUpdated(data));
      },
    }),
    changePassword: build.mutation<void, ChangeCustomerPasswordBody>({
      query: (body) => ({ url: '/identity/customer/me/password', method: 'PUT', body }),
    }),
    signOutOtherDevices: build.mutation<void, void>({
      query: () => ({ url: '/identity/customer/me/sessions/end-others', method: 'POST' }),
    }),
    deleteAccount: build.mutation<void, { password: string }>({
      query: (body) => ({ url: '/identity/customer/me/delete', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        await queryFulfilled;
        rememberSession(false);
        dispatch(signedOut({ byUser: true }));
        dispatch(storefrontApi.util.resetApiState());
      },
    }),

    addresses: build.query<CustomerAddress[], void>({
      query: () => '/identity/customer/me/addresses',
      providesTags: ['Addresses'],
    }),
    addAddress: build.mutation<CustomerAddress, CustomerAddressBody>({
      query: (body) => ({ url: '/identity/customer/me/addresses', method: 'POST', body }),
      invalidatesTags: ['Addresses'],
    }),
    updateAddress: build.mutation<CustomerAddress, CustomerAddressBody & { id: string }>({
      query: ({ id, ...body }) => ({
        url: `/identity/customer/me/addresses/${id}`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: ['Addresses'],
    }),
    removeAddress: build.mutation<void, string>({
      query: (id) => ({ url: `/identity/customer/me/addresses/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Addresses'],
    }),

    restaurantReviews: build.query<
      RestaurantReviews,
      RestaurantReviewsQuery & { restaurantId: string }
    >({
      query: ({ restaurantId, ...params }) => ({
        url: `/order/public/restaurants/${restaurantId}/reviews`,
        params,
      }),
      providesTags: ['Reviews'],
    }),
    ratings: build.query<RestaurantRatings, string[]>({
      query: (ids) => ({
        url: '/order/public/ratings',
        params: { ids: [...ids].sort().join(',') },
      }),
      providesTags: ['Reviews'],
    }),
    reviewOrder: build.mutation<OrderReview, CustomerReviewBody & { orderId: string }>({
      query: ({ orderId, ...body }) => ({
        url: `/order/customer/orders/${orderId}/review`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: (_r, _e, { orderId }) => [
        'Reviews',
        'CustomerOrders',
        { type: 'CustomerOrders', id: orderId },
      ],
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
  useLazySearchAddressQuery,
  useLazyReverseGeocodeQuery,
  useSearchRestaurantsQuery,
  useGetMenuQuery,
  usePlaceOrderMutation,
  usePaymentOptionsQuery,
  useDeliveryQuoteQuery,
  useOrderPaymentQuery,
  useSignUpMutation,
  useSignInMutation,
  useSignOutMutation,
  useUpdateProfileMutation,
  useMyOrdersQuery,
  useMyOrderQuery,
  useChangeEmailMutation,
  useChangePasswordMutation,
  useSignOutOtherDevicesMutation,
  useDeleteAccountMutation,
  useAddressesQuery,
  useAddAddressMutation,
  useUpdateAddressMutation,
  useRemoveAddressMutation,
  useRestaurantReviewsQuery,
  useRatingsQuery,
  useReviewOrderMutation,
} = storefrontApi;
