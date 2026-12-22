import type {
  CustomerMessage,
  EmailPreview,
  EmailPreviewBody,
  NotificationFeed,
  NotificationSettings,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { baseApi } from './base-api';

const N = '/insights/notifications';
const scoped = (organizationId: string) => ({ [HEADERS.organizationId]: organizationId });

/** Whose in-app notifications: a restaurant's (its id), or Dishpatch ops'. */
export type Feed = { organizationId: string } | 'ops';
const feedRequest = (feed: Feed) =>
  feed === 'ops'
    ? { url: '/insights/ops/notifications/feed' }
    : { url: `${N}/feed`, headers: scoped(feed.organizationId) };

/** Customer emails and in-app notifications (insights-service → notifications). */
export const notificationsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    notificationFeed: build.query<NotificationFeed, Feed>({
      query: feedRequest,
      providesTags: ['Notifications'],
    }),
    markNotificationsRead: build.mutation<void, Feed>({
      query: (feed) => {
        const request = feedRequest(feed);
        return { ...request, url: `${request.url}/read`, method: 'POST' };
      },
      // The badge clears at once; which ones were new stays visible until the next refresh.
      async onQueryStarted(feed, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          notificationsApi.util.updateQueryData('notificationFeed', feed, (draft) => {
            draft.unread = 0;
          }),
        );
        queryFulfilled.catch(patch.undo);
      },
    }),
    notificationSettings: build.query<NotificationSettings, string>({
      query: (organizationId) => ({ url: `${N}/settings`, headers: scoped(organizationId) }),
      providesTags: ['NotificationSettings'],
    }),
    setNotificationSettings: build.mutation<
      NotificationSettings,
      { organizationId: string; body: NotificationSettings }
    >({
      query: ({ organizationId, body }) => ({
        url: `${N}/settings`,
        method: 'PUT',
        headers: scoped(organizationId),
        body,
      }),
      invalidatesTags: ['NotificationSettings'],
    }),
    emailPreview: build.query<EmailPreview, EmailPreviewBody & { organizationId: string }>({
      query: ({ organizationId, ...body }) => ({
        url: `${N}/preview`,
        method: 'POST',
        headers: scoped(organizationId),
        body,
      }),
      keepUnusedDataFor: 0,
    }),
    customerMessages: build.query<
      CustomerMessage[],
      { organizationId: string; orderId?: string; problems?: boolean }
    >({
      query: ({ organizationId, orderId, problems }) => ({
        url: `${N}/messages`,
        headers: scoped(organizationId),
        params: { ...(orderId ? { orderId } : {}), ...(problems ? { problems: true } : {}) },
      }),
      providesTags: ['CustomerMessages'],
    }),
    resendMessage: build.mutation<CustomerMessage, string>({
      query: (id) => ({ url: `${N}/messages/${id}/resend`, method: 'POST' }),
      invalidatesTags: ['CustomerMessages'],
    }),
  }),
});

export const {
  useNotificationFeedQuery,
  useMarkNotificationsReadMutation,
  useNotificationSettingsQuery,
  useSetNotificationSettingsMutation,
  useEmailPreviewQuery,
  useCustomerMessagesQuery,
  useResendMessageMutation,
} = notificationsApi;
