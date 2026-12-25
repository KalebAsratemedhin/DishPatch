import { z } from 'zod';
import { addressSchema, geoPointSchema } from '../api/organization.js';
import { FULFILLMENTS, ORDER_STATUSES } from '../api/orders.js';
import { defineEvent } from '../envelope.js';

const ref = {
  orderId: z.string(),
  organizationId: z.string(),
  branchId: z.string(),
  number: z.number().int(),
};

/** Everything downstream needs (logistics: where and when; insights: what and how much). */
export const orderCreated = defineEvent(
  'order.created',
  1,
  z.object({
    ...ref,
    channel: z.string(),
    status: z.enum(ORDER_STATUSES),
    fulfillment: z.enum(FULFILLMENTS),
    customer: z.object({
      name: z.string(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
    }),
    deliveryAddress: addressSchema
      .extend({ location: geoPointSchema, instructions: z.string().nullable() })
      .nullable(),
    items: z.array(
      z.object({
        itemId: z.string(),
        name: z.string(),
        quantity: z.number().int(),
        lineTotalMinor: z.number().int(),
      }),
    ),
    currency: z.string(),
    subtotalMinor: z.number().int(),
    totalMinor: z.number().int(),
    prepTimeMinutes: z.number().int(),
    createdAt: z.string().nullish(),
    /** Lets whoever has it review the order (a secret: only for the customer's emails). */
    reviewToken: z.string().nullish(),
  }),
);

export const orderAccepted = defineEvent(
  'order.accepted',
  1,
  z.object({
    ...ref,
    fulfillment: z.enum(FULFILLMENTS),
    prepTimeMinutes: z.number().int(),
    readyAt: z.string(),
    /** Delivery orders: what dispatch needs besides the restaurant (which it looks up). */
    delivery: z
      .object({
        restaurantName: z.string().nullable(),
        branchName: z.string().nullable(),
        customer: z.object({ name: z.string(), phone: z.string().nullable() }),
        dropoff: addressSchema.extend({
          location: geoPointSchema,
          instructions: z.string().nullable(),
        }),
        itemCount: z.number().int(),
        notes: z.string().nullable(),
      })
      .nullish(),
  }),
);

export const orderRejected = defineEvent(
  'order.rejected',
  1,
  z.object({ ...ref, reason: z.string().nullable(), automatic: z.boolean() }),
);

/** Every transition, including the ones with their own event. */
export const orderStatusChanged = defineEvent(
  'order.status_changed',
  1,
  z.object({
    ...ref,
    from: z.enum(ORDER_STATUSES),
    to: z.enum(ORDER_STATUSES),
    reason: z.string().nullable(),
    at: z.string().nullish(),
  }),
);

export const orderReadyForPickup = defineEvent(
  'order.ready_for_pickup',
  1,
  z.object({ ...ref, fulfillment: z.enum(FULFILLMENTS) }),
);

export const orderCancelled = defineEvent(
  'order.cancelled',
  1,
  z.object({ ...ref, from: z.enum(ORDER_STATUSES), reason: z.string().nullable() }),
);

/** The kitchen changed its estimate (couriers should arrive later or sooner). */
export const orderPrepTimeChanged = defineEvent(
  'order.prep_time_changed',
  1,
  z.object({ ...ref, prepTimeMinutes: z.number().int(), readyAt: z.string() }),
);

/** A customer rated an order, or changed the rating. */
export const ratingSubmitted = defineEvent(
  'rating.submitted',
  1,
  z.object({
    ...ref,
    /** 1–5. */
    rating: z.number().int(),
    /** Of the courier who brought it, when given. */
    courierRating: z.number().int().nullable(),
    /**
     * The order the restaurant's rating counts for, when a customer changed their review from a
     * later order (`courierRating` is always for `orderId`).
     */
    ratedOrder: z.object({ orderId: z.string(), branchId: z.string() }).nullish(),
    hasComment: z.boolean(),
    at: z.string(),
  }),
);
