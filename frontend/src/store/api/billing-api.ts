import type {
  BillingOverview,
  CheckoutLink,
  InvoiceDetail,
  InvoiceSummary,
  PayoutAccount,
  PlanId,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { baseApi } from './base-api';

const B = '/merchant/billing';
const scoped = (organizationId: string) => ({ [HEADERS.organizationId]: organizationId });

/** Plan, usage, invoices and payment (merchant-service → billing). Owners only. */
export const billingApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    billing: build.query<BillingOverview, string>({
      query: (organizationId) => ({ url: B, headers: scoped(organizationId) }),
      providesTags: ['Billing'],
    }),
    changePlan: build.mutation<BillingOverview, PlanId>({
      query: (plan) => ({ url: `${B}/plan`, method: 'PUT', body: { plan } }),
      invalidatesTags: ['Billing'],
    }),
    /** Both answer with a page on Stripe to send the browser to. */
    addCard: build.mutation<CheckoutLink, void>({
      query: () => ({ url: `${B}/card`, method: 'POST' }),
    }),
    payInvoice: build.mutation<CheckoutLink, string>({
      query: (id) => ({ url: `${B}/invoices/${id}/pay`, method: 'POST' }),
      // Refused: it was paid meanwhile.
      invalidatesTags: (_result, error) => (error ? ['Billing'] : []),
    }),
    removeCard: build.mutation<BillingOverview, void>({
      query: () => ({ url: `${B}/card`, method: 'DELETE' }),
      invalidatesTags: ['Billing'],
    }),
    /** Back from Stripe's page: applies what happened there. */
    confirmCheckout: build.mutation<BillingOverview, string>({
      query: (sessionId) => ({
        url: `${B}/checkout/confirm`,
        method: 'POST',
        body: { sessionId },
      }),
      invalidatesTags: ['Billing'],
    }),
    /** The restaurant's own Stripe account, for customers' payments. */
    payoutAccount: build.query<PayoutAccount, string>({
      query: (organizationId) => ({ url: `${B}/account`, headers: scoped(organizationId) }),
      providesTags: ['Billing'],
    }),
    connectAccount: build.mutation<CheckoutLink, void>({
      query: () => ({ url: `${B}/account/connect`, method: 'POST' }),
    }),
    invoices: build.query<InvoiceSummary[], string>({
      query: (organizationId) => ({ url: `${B}/invoices`, headers: scoped(organizationId) }),
      providesTags: ['Billing'],
    }),
    invoice: build.query<InvoiceDetail, string>({
      query: (id) => `${B}/invoices/${id}`,
      providesTags: ['Billing'],
    }),
    /** An object URL of the PDF; the caller revokes it. */
    invoicePdf: build.mutation<string, string>({
      query: (id) => ({
        url: `${B}/invoices/${id}/pdf`,
        responseHandler: async (response) =>
          response.ok ? URL.createObjectURL(await response.blob()) : response.json(),
      }),
    }),
  }),
});

export const {
  useBillingQuery,
  useChangePlanMutation,
  useAddCardMutation,
  usePayInvoiceMutation,
  useRemoveCardMutation,
  useConfirmCheckoutMutation,
  useInvoicesQuery,
  usePayoutAccountQuery,
  useConnectAccountMutation,
  useInvoiceQuery,
  useInvoicePdfMutation,
} = billingApi;
