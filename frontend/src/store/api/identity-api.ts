import type {
  ApiKeySummary,
  AuthResponse,
  CreateApiKeyBody,
  CreatedApiKey,
  LoginBody,
  RegisterBody,
  UserProfile,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { signedIn, signedOut } from '../auth-slice';
import { baseApi } from './base-api';

export const identityApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    register: build.mutation<AuthResponse, RegisterBody>({
      query: (body) => ({ url: '/identity/auth/register', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(signedIn(data));
      },
    }),
    login: build.mutation<AuthResponse, LoginBody>({
      query: (body) => ({ url: '/identity/auth/login', method: 'POST', body }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(baseApi.util.resetApiState());
        dispatch(signedIn(data));
      },
    }),
    logout: build.mutation<void, void>({
      query: () => ({ url: '/identity/auth/logout', method: 'POST' }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        await queryFulfilled.catch(() => undefined);
        dispatch(signedOut());
        dispatch(baseApi.util.resetApiState());
      },
    }),
    forgotPassword: build.mutation<void, { email: string }>({
      query: (body) => ({ url: '/identity/auth/password/forgot', method: 'POST', body }),
    }),
    resetPassword: build.mutation<void, { token: string; password: string }>({
      query: (body) => ({ url: '/identity/auth/password/reset', method: 'POST', body }),
    }),
    verifyEmail: build.mutation<void, { token: string }>({
      query: (body) => ({ url: '/identity/auth/email/verify', method: 'POST', body }),
      invalidatesTags: ['Me'],
    }),
    resendVerification: build.mutation<void, void>({
      query: () => ({ url: '/identity/me/email/resend-verification', method: 'POST' }),
    }),
    getMe: build.query<UserProfile, void>({ query: () => '/identity/me', providesTags: ['Me'] }),
    listApiKeys: build.query<ApiKeySummary[], string>({
      query: (organizationId) => ({
        url: '/identity/api-keys',
        headers: { [HEADERS.organizationId]: organizationId },
      }),
      providesTags: ['ApiKeys'],
    }),
    createApiKey: build.mutation<CreatedApiKey, CreateApiKeyBody>({
      query: (body) => ({ url: '/identity/api-keys', method: 'POST', body }),
      invalidatesTags: ['ApiKeys'],
    }),
    revokeApiKey: build.mutation<void, string>({
      query: (id) => ({ url: `/identity/api-keys/${id}`, method: 'DELETE' }),
      invalidatesTags: ['ApiKeys'],
    }),
  }),
});

export const {
  useRegisterMutation,
  useLoginMutation,
  useLogoutMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  useVerifyEmailMutation,
  useResendVerificationMutation,
  useGetMeQuery,
  useListApiKeysQuery,
  useCreateApiKeyMutation,
  useRevokeApiKeyMutation,
} = identityApi;
