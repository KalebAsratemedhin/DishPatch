import type { OrderReview } from '@dishpatch/contracts';
import type { DishRating, Order, Review } from '../../generated/prisma/client.js';

/** How long after placing an order its customer can review it (or change the review). */
export const REVIEW_WINDOW_DAYS = 30;

/** Delivered, or collected for pickup. */
export const isReceived = (order: Pick<Order, 'status' | 'fulfillment'>) =>
  order.status === 'delivered' || (order.fulfillment === 'pickup' && order.status === 'picked_up');

/** Received, and recent enough. */
export function isReviewable(
  order: Pick<Order, 'status' | 'fulfillment' | 'createdAt'>,
  now = new Date(),
): boolean {
  return (
    isReceived(order) && now.getTime() - order.createdAt.getTime() < REVIEW_WINDOW_DAYS * 86_400_000
  );
}

/** A Dishpatch courier delivered it (not the restaurant itself). */
export const broughtByCourier = (order: Pick<Order, 'deliveryStatus' | 'courierName'>) =>
  order.deliveryStatus === 'delivered' && Boolean(order.courierName);

/** The first name of the courier who brought it; null when none did. */
export const courierFirstName = (order: Pick<Order, 'deliveryStatus' | 'courierName'>) =>
  broughtByCourier(order) ? order.courierName!.trim().split(/\s+/)[0]! : null;

/** The customer's review of the restaurant as seen from one of their orders: with its dishes. */
export const toOrderReview = (
  review: Review & { dishes: DishRating[] },
  order: { items: { itemId: string }[] },
): OrderReview => ({
  rating: review.rating,
  comment: review.comment,
  dishes: review.dishes
    .filter((d) => order.items.some((item) => item.itemId === d.itemId))
    .map((d) => ({ itemId: d.itemId, name: d.name, rating: d.rating })),
  createdAt: review.createdAt.toISOString(),
  updatedAt: review.updatedAt.toISOString(),
});

/** "Cara Diner" → "Cara D." */
export function authorName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? 'Customer');
}

export const roundRating = (value: number | null) => Math.round((value ?? 0) * 10) / 10;
