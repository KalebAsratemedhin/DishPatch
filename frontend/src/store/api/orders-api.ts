import type {
  ListOrdersQuery,
  Order,
  OrderBody,
  OrderDetail,
  OrderPage,
  OrderSettings,
  OrderSettingsBody,
  OrderStatus,
  PlacedOrder,
  PublicOrderBody,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import type { AppDispatch } from '../index';
import { baseApi } from './base-api';

const scoped = (organizationId: string) => ({ [HEADERS.organizationId]: organizationId });

/** The live board's query: in-progress orders of one branch (or every branch, for owners). */
export interface BoardArgs {
  organizationId: string;
  branchId: string | null;
}

export type HistoryArgs = Omit<ListOrdersQuery, 'limit'> & { organizationId: string };

const query = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  return search.toString();
};

export const ordersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Up to 100 active orders: a kitchen's board, not its history. */
    getBoard: build.query<Order[], BoardArgs>({
      query: ({ organizationId, branchId }) => ({
        url: `/order/orders?${query({ status: 'active', branchId, limit: 100 })}`,
        headers: scoped(organizationId),
      }),
      transformResponse: (page: OrderPage) => page.orders,
      providesTags: [{ type: 'Orders', id: 'BOARD' }],
    }),
    /** One page of history; pass the previous page's nextCursor for the next. */
    listOrders: build.query<OrderPage, HistoryArgs>({
      query: ({ organizationId, ...params }) => ({
        url: `/order/orders?${query({ ...params, limit: 30 })}`,
        headers: scoped(organizationId),
      }),
      providesTags: [{ type: 'Orders', id: 'LIST' }],
    }),
    getOrder: build.query<OrderDetail, string>({
      query: (id) => `/order/orders/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Orders', id }],
    }),
    placeOrder: build.mutation<PlacedOrder, OrderBody & { idempotencyKey: string }>({
      query: ({ idempotencyKey, ...body }) => ({
        url: '/order/orders',
        method: 'POST',
        body,
        headers: { 'idempotency-key': idempotencyKey },
      }),
      invalidatesTags: [
        { type: 'Orders', id: 'BOARD' },
        { type: 'Orders', id: 'LIST' },
      ],
    }),
    /** A customer's own order, from the public ordering page (no sign-in). */
    placePublicOrder: build.mutation<
      PlacedOrder,
      PublicOrderBody & { branchId: string; idempotencyKey: string }
    >({
      query: ({ branchId, idempotencyKey, ...body }) => ({
        url: `/order/public/branches/${branchId}/orders`,
        method: 'POST',
        body,
        headers: { 'idempotency-key': idempotencyKey },
      }),
    }),
    transitionOrder: build.mutation<
      Order,
      { id: string; to: OrderStatus; reason?: string; board?: BoardArgs }
    >({
      query: ({ id, to, reason }) => ({
        url: `/order/orders/${id}/transitions`,
        method: 'POST',
        body: { to, reason },
      }),
      // Optimistic on the board: the card moves at once and moves back if the change fails.
      async onQueryStarted({ id, to, board }, { dispatch, queryFulfilled }) {
        const patch = board
          ? dispatch(
              ordersApi.util.updateQueryData('getBoard', board, (draft) => {
                const order = draft.find((o) => o.id === id);
                if (order) order.status = to;
              }),
            )
          : null;
        try {
          const { data } = await queryFulfilled;
          upsertOrder(dispatch, data);
        } catch {
          patch?.undo();
        }
      },
      invalidatesTags: (_r, _e, { id }) => [
        { type: 'Orders', id },
        { type: 'Orders', id: 'LIST' },
      ],
    }),
    setPrepTime: build.mutation<Order, { id: string; minutes: number }>({
      query: ({ id, minutes }) => ({
        url: `/order/orders/${id}/prep-time`,
        method: 'PATCH',
        body: { minutes },
      }),
      async onQueryStarted(_args, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({ data: null }));
        if (data) upsertOrder(dispatch, data);
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Orders', id }],
    }),
    getOrderSettings: build.query<OrderSettings, string>({
      query: (branchId) => `/order/branches/${branchId}/order-settings`,
      providesTags: (_r, _e, id) => [{ type: 'OrderSettings', id }],
    }),
    setOrderSettings: build.mutation<OrderSettings, { branchId: string; body: OrderSettingsBody }>({
      query: ({ branchId, body }) => ({
        url: `/order/branches/${branchId}/order-settings`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: (_r, _e, { branchId }) => [{ type: 'OrderSettings', id: branchId }],
    }),
  }),
});

/**
 * Puts a changed order into every cached board it belongs on (and takes it off when it's done),
 * and refreshes an open detail view. Used for live updates and mutation results.
 */
export function upsertOrder(dispatch: AppDispatch, order: Order) {
  const active = ['received', 'accepted', 'preparing', 'ready_for_pickup', 'picked_up'].includes(
    order.status,
  );
  dispatch((_, getState) => {
    const boards = ordersApi.util.selectInvalidatedBy(getState(), [
      { type: 'Orders', id: 'BOARD' },
    ]);
    for (const { endpointName, originalArgs } of boards) {
      if (endpointName !== 'getBoard') continue;
      const args = originalArgs as BoardArgs;
      if (args.organizationId !== order.organizationId) continue;
      if (args.branchId && args.branchId !== order.branchId) continue;
      dispatch(
        ordersApi.util.updateQueryData('getBoard', args, (draft) => {
          const at = draft.findIndex((o) => o.id === order.id);
          if (!active) {
            if (at >= 0) draft.splice(at, 1);
          } else if (at >= 0) {
            draft[at] = order;
          } else {
            draft.unshift(order);
          }
        }),
      );
    }
    dispatch(
      ordersApi.util.updateQueryData('getOrder', order.id, (draft) => {
        Object.assign(draft, order);
      }),
    );
  });
}

export const {
  useGetBoardQuery,
  useListOrdersQuery,
  useGetOrderQuery,
  usePlaceOrderMutation,
  usePlacePublicOrderMutation,
  useTransitionOrderMutation,
  useSetPrepTimeMutation,
  useGetOrderSettingsQuery,
  useSetOrderSettingsMutation,
} = ordersApi;
