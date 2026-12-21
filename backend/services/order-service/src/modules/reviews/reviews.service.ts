import { AppError, NotFoundError, ValidationError } from '@dishpatch/common';
import type {
  OrderReview,
  PublicReview,
  RatingSummary,
  RestaurantRatings,
  RestaurantReviews,
  restaurantReviewsQuery,
  reviewBody,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Db } from '../../infra/db.js';
import { authorName, isReviewable, roundRating, toOrderReview } from './reviews.js';

const encodeCursor = (row: { createdAt: Date; id: string }) =>
  Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string) {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const date = new Date(at ?? '');
  if (!id || Number.isNaN(date.getTime())) throw new AppError(400, 'BAD_CURSOR', 'Invalid cursor');
  return { createdAt: date, id };
}

export interface ReviewsDeps {
  db: Db;
  now?: () => Date;
}

/** Customers' reviews of restaurants and dishes, and the ratings shown from them. */
export function createReviewsService({ db, now = () => new Date() }: ReviewsDeps) {
  return {
    /** Adds or replaces the review of one of the customer's received orders. */
    async review(
      customer: { customerId: string; name: string },
      orderId: string,
      input: z.output<typeof reviewBody>,
    ): Promise<OrderReview> {
      const order = await db.order.findFirst({
        where: { id: orderId, customerId: customer.customerId },
        include: { items: { select: { itemId: true, name: true } } },
      });
      if (!order) throw new NotFoundError('Order not found');
      if (!isReviewable(order, now())) {
        throw new AppError(
          409,
          'ORDER_NOT_REVIEWABLE',
          'You can review an order once you’ve received it, for 30 days',
        );
      }
      const names = new Map(order.items.map((item) => [item.itemId, item.name]));
      const unknown = input.dishes.find((dish) => !names.has(dish.itemId));
      if (unknown) throw new ValidationError(undefined, 'Rate only dishes from this order');

      const dishes = input.dishes.map((dish) => ({
        itemId: dish.itemId,
        organizationId: order.organizationId,
        name: names.get(dish.itemId)!,
        rating: dish.rating,
      }));
      const review = await db.$transaction(async (tx) => {
        const saved = await tx.review.upsert({
          where: { orderId },
          create: {
            orderId,
            customerId: customer.customerId,
            organizationId: order.organizationId,
            branchId: order.branchId,
            branchName: order.branchName,
            author: authorName(customer.name),
            rating: input.rating,
            comment: input.comment,
          },
          update: { rating: input.rating, comment: input.comment },
        });
        await tx.dishRating.deleteMany({ where: { reviewId: saved.id } });
        await tx.dishRating.createMany({
          data: dishes.map((dish) => ({ ...dish, reviewId: saved.id })),
        });
        return tx.review.findUniqueOrThrow({
          where: { id: saved.id },
          include: { dishes: true },
        });
      });
      return toOrderReview(review);
    },

    /** The restaurant's rating, its dishes' ratings and a page of reviews, newest first. */
    async forRestaurant(
      organizationId: string,
      query: z.output<typeof restaurantReviewsQuery>,
    ): Promise<RestaurantReviews> {
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      const [byRating, byDish, rows] = await Promise.all([
        db.review.groupBy({
          by: ['rating'],
          where: { organizationId },
          _count: { _all: true },
        }),
        db.dishRating.groupBy({
          by: ['itemId'],
          where: { organizationId },
          _avg: { rating: true },
          _count: { _all: true },
        }),
        db.review.findMany({
          where: {
            organizationId,
            ...(query.withComments ? { comment: { not: null } } : {}),
            ...(cursor
              ? {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          include: { dishes: { orderBy: { rating: 'desc' } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
      ]);

      const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
      let total = 0;
      for (const row of byRating) {
        distribution[row.rating - 1] = row._count._all;
        total += row.rating * row._count._all;
      }
      const count = distribution.reduce((a, b) => a + b, 0);
      const page = rows.slice(0, query.limit);
      return {
        summary: count ? { average: roundRating(total / count), count, distribution } : null,
        dishes: Object.fromEntries(
          byDish.map((row): [string, RatingSummary] => [
            row.itemId,
            { average: roundRating(row._avg.rating), count: row._count._all },
          ]),
        ),
        reviews: page.map((row): PublicReview => ({
          id: row.id,
          rating: row.rating,
          comment: row.comment,
          author: row.author,
          branchName: row.branchName,
          dishes: row.dishes.map((d) => ({ name: d.name, rating: d.rating })),
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    /** Ratings of several restaurants at once (discovery cards). */
    async ratings(organizationIds: string[]): Promise<RestaurantRatings> {
      if (!organizationIds.length) return { ratings: {} };
      const rows = await db.review.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: organizationIds } },
        _avg: { rating: true },
        _count: { _all: true },
      });
      return {
        ratings: Object.fromEntries(
          rows.map((row) => [
            row.organizationId,
            { average: roundRating(row._avg.rating), count: row._count._all },
          ]),
        ),
      };
    },

    /** After an account is closed: its orders and reviews stay, no longer linked to anyone. */
    async forgetCustomer(customerId: string): Promise<void> {
      await db.$transaction([
        db.review.updateMany({
          where: { customerId },
          data: { customerId: null, author: 'Former customer' },
        }),
        db.order.updateMany({ where: { customerId }, data: { customerId: null } }),
      ]);
    },
  };
}

export type ReviewsService = ReturnType<typeof createReviewsService>;
