import { ACTIVE_ORDER_STATUSES } from '@dishpatch/contracts';
import type {
  CustomerOrder,
  DeliveryAddress,
  DeliveryStatus,
  Order as OrderDto,
  OrderDetail,
  OrderHistoryEntry,
  OrderLineOption,
  OrderActorKind,
  Vehicle,
} from '@dishpatch/contracts';
import type {
  DishRating,
  Order,
  OrderItem,
  OrderTransition,
  Review,
} from '../../generated/prisma/client.js';
import { courierFirstName, isReceived, isReviewable, toOrderReview } from '../reviews/reviews.js';

export type OrderWithItems = Order & { items: OrderItem[] };

export const toOrder = (order: OrderWithItems): OrderDto => ({
  id: order.id,
  number: order.number,
  organizationId: order.organizationId,
  branchId: order.branchId,
  channel: order.channel,
  status: order.status,
  fulfillment: order.fulfillment,
  customer: { name: order.customerName, phone: order.customerPhone, email: order.customerEmail },
  deliveryAddress: (order.deliveryAddress as DeliveryAddress | null) ?? null,
  notes: order.notes,
  items: [...order.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      itemId: item.itemId,
      name: item.name,
      quantity: item.quantity,
      unitPriceMinor: item.unitPriceMinor,
      lineTotalMinor: item.lineTotalMinor,
      options: item.options as unknown as OrderLineOption[],
      notes: item.notes,
    })),
  currency: order.currency,
  subtotalMinor: order.subtotalMinor,
  deliveryFeeMinor: order.deliveryFeeMinor,
  totalMinor: order.totalMinor,
  paymentStatus: order.paymentStatus,
  prepTimeMinutes: order.prepTimeMinutes,
  acceptBy: order.acceptBy?.toISOString() ?? null,
  acceptedAt: order.acceptedAt?.toISOString() ?? null,
  readyAt: order.readyAt?.toISOString() ?? null,
  externalRef: order.externalRef,
  menuVersion: order.menuVersion,
  delivery: order.deliveryStatus
    ? {
        status: order.deliveryStatus as DeliveryStatus,
        courier: order.courierName
          ? {
              name: order.courierName,
              phone: order.courierPhone,
              vehicle: order.courierVehicle as Vehicle,
            }
          : null,
        pickupEtaAt: order.pickupEtaAt?.toISOString() ?? null,
        dropoffEtaAt: order.dropoffEtaAt?.toISOString() ?? null,
        unassignable: order.deliveryUnassignable,
        trackingToken: order.trackingToken,
      }
    : null,
  createdAt: order.createdAt.toISOString(),
  updatedAt: order.updatedAt.toISOString(),
});

export const toHistoryEntry = (row: OrderTransition): OrderHistoryEntry => ({
  id: row.id,
  from: row.fromStatus,
  to: row.toStatus,
  note: row.note,
  actor: { kind: row.actorKind as OrderActorKind, id: row.actorId, name: row.actorName },
  at: row.createdAt.toISOString(),
});

export const toDetail = (order: OrderWithItems & { history: OrderTransition[] }): OrderDetail => ({
  ...toOrder(order),
  history: [...order.history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(toHistoryEntry),
});

/** Statuses whose note is the reason, shown to the customer. */
const WITH_REASON = new Set(['rejected', 'cancelled', 'failed']);

/** An order as its customer sees it: no staff notes, just the steps (and why, if it stopped). */
export const toCustomerOrder = (
  order: OrderWithItems & {
    history: OrderTransition[];
  },
  /** Their review of the restaurant, from this order or another one. */
  review: (Review & { dishes: DishRating[] }) | null,
  now = new Date(),
): CustomerOrder => {
  const dto = toOrder(order);
  const courierName = courierFirstName(order);
  return {
    id: dto.id,
    number: dto.number,
    restaurantName: order.restaurantName,
    branchId: dto.branchId,
    branchName: order.branchName,
    status: dto.status,
    fulfillment: dto.fulfillment,
    deliveryAddress: dto.deliveryAddress,
    notes: dto.notes,
    items: dto.items,
    currency: dto.currency,
    deliveryFeeMinor: dto.deliveryFeeMinor,
    totalMinor: dto.totalMinor,
    readyAt: dto.readyAt,
    createdAt: dto.createdAt,
    timeline: [...order.history]
      .filter((row) => row.fromStatus !== row.toStatus)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((row) => ({
        status: row.toStatus,
        at: row.createdAt.toISOString(),
        reason: WITH_REASON.has(row.toStatus) ? row.note : null,
      })),
    trackingToken:
      order.fulfillment === 'delivery' &&
      (ACTIVE_ORDER_STATUSES as readonly string[]).includes(order.status)
        ? order.trackingToken
        : null,
    review: review && isReceived(order) ? toOrderReview(review, order) : null,
    reviewable: isReviewable(order, now),
    courier: courierName ? { name: courierName, rating: order.courierRating } : null,
    paymentStatus: order.paymentStatus,
    paymentToken: order.paymentStatus === 'pending' ? order.paymentToken : null,
  };
};
