import type {
  LinkReviewBody,
  MerchantReport,
  OpsReport,
  OpsReportQuery,
  ReportQuery,
  ReviewInvitation,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { baseApi } from './base-api';

type OfOrganization = ReportQuery & { organizationId: string };

const params = ({ from, to, branchId }: ReportQuery) => ({
  from,
  to,
  ...(branchId ? { branchId } : {}),
});

/** Reports (insights-service → analytics), and rating an order from an emailed link. */
export const analyticsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    report: build.query<MerchantReport, OfOrganization>({
      query: ({ organizationId, ...query }) => ({
        url: '/insights/analytics/report',
        params: params(query),
        headers: { [HEADERS.organizationId]: organizationId },
      }),
      // Reports move with every order: don't show one from minutes ago when coming back.
      keepUnusedDataFor: 60,
    }),
    /** An object URL of the CSV file; the caller revokes it. */
    exportReport: build.mutation<string, OfOrganization>({
      query: ({ organizationId, ...query }) => ({
        url: '/insights/analytics/export.csv',
        params: params(query),
        headers: { [HEADERS.organizationId]: organizationId },
        responseHandler: async (response) =>
          response.ok ? URL.createObjectURL(await response.blob()) : response.json(),
      }),
    }),
    opsReport: build.query<OpsReport, OpsReportQuery>({
      query: (query) => ({ url: '/insights/ops/analytics/report', params: query }),
      keepUnusedDataFor: 60,
    }),
    reviewInvitation: build.query<ReviewInvitation, string>({
      query: (token) => `/order/public/reviews/${encodeURIComponent(token)}`,
    }),
    reviewByLink: build.mutation<ReviewInvitation, LinkReviewBody & { token: string }>({
      query: ({ token, ...body }) => ({
        url: `/order/public/reviews/${encodeURIComponent(token)}`,
        method: 'PUT',
        body,
      }),
      async onQueryStarted({ token }, { dispatch, queryFulfilled }) {
        const saved = await queryFulfilled.catch(() => null);
        if (saved) {
          dispatch(analyticsApi.util.upsertQueryData('reviewInvitation', token, saved.data));
        }
      },
    }),
  }),
});

export const {
  useReportQuery,
  useExportReportMutation,
  useOpsReportQuery,
  useReviewInvitationQuery,
  useReviewByLinkMutation,
} = analyticsApi;
