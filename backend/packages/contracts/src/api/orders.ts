import { z } from 'zod';
import type { DeliveryStatus } from './dispatch.js';
import { emailSchema } from './identity.js';
import type { Vehicle } from './logistics.js';
import { addressSchema, geoPointSchema, type Address, type GeoPoint } from './organization.js';

/**
 * Orders (order-service). Prices are integers in the currency's minor unit, copied from the menu
 * when the order is placed (later menu changes never alter an order).
 */

export const ORDER_STATUSES = [
  'received',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'delivered',
  'rejected',
  'cancelled',
  'failed',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Orders still in progress (shown on the live board). */
export const ACTIVE_ORDER_STATUSES = [
  'received',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
] as const satisfies readonly OrderStatus[];

/** The lifecycle: which status may follow which. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'ready_for_pickup', 'cancelled'],
  preparing: ['ready_for_pickup', 'cancelled'],
  ready_for_pickup: ['picked_up', 'cancelled'],
  picked_up: ['delivered', 'failed'],
  delivered: [],
  rejected: [],
  cancelled: [],
  failed: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) =>
  ORDER_TRANSITIONS[from].includes(to);

/**
 * Online payment. `none`: the customer pays the restaurant directly. Orders `pending` payment (or
 * `expired`: never paid) haven't reached the restaurant. Paid orders that are rejected or cancelled
 * are refunded.
 */
export const PAYMENT_STATUSES = [
  'none',
  'pending',
  'paid',
  'refunding',
  'refunded',
  'expired',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENTS = ['delivery', 'pickup'] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];

/** `web`, `app`, `phone`, or `partner:<name>`. */
export type OrderChannel = string;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value ? value : null))
    .nullish()
    .transform((value) => value ?? null);

export const customerSchema = z.object({
  name: z.string().trim().min(1, 'Enter the customer’s name').max(120),
  phone: text(40),
  /** Needed for order emails; phone orders may leave it out. */
  email: emailSchema.nullish().transform((value) => value ?? null),
});
export type Customer = z.output<typeof customerSchema>;

export const deliveryAddressSchema = addressSchema.extend({
  /** Leave out to geocode the address. */
  location: geoPointSchema.optional(),
  /** For the courier: floor, door code, landmarks. */
  instructions: text(300),
});

export const orderLineBody = z.object({
  itemId: z.uuid(),
  quantity: z.number().int().min(1).max(50),
  optionIds: z.array(z.uuid()).max(40).default([]),
  notes: text(200),
});

const orderFields = {
  fulfillment: z.enum(FULFILLMENTS),
  customer: customerSchema,
  deliveryAddress: deliveryAddressSchema.nullish().transform((value) => value ?? null),
  items: z.array(orderLineBody).min(1, 'Add at least one item').max(100),
  notes: text(500),
};

const needsAddress = <T extends { fulfillment: Fulfillment; deliveryAddress: unknown }>(order: T) =>
  order.fulfillment === 'pickup' || order.deliveryAddress !== null;
const addressRule = {
  message: 'Delivery orders need an address',
  path: ['deliveryAddress'],
};

/** Orders placed by the merchant (phone) or a partner with an API key. */
export const orderBody = z
  .object({
    branchId: z.uuid(),
    ...orderFields,
    /** The partner's own order id (shown on the ticket, used for de-duplication). */
    externalRef: text(100),
  })
  .refine(needsAddress, addressRule);
export type OrderBody = z.input<typeof orderBody>;

/** The public ordering API for the merchant's own website or app (no sign-in). */
export const publicOrderBody = z
  .object({
    ...orderFields,
    channel: z.enum(['web', 'app']).default('web'),
    /** Pay by card first: send the customer to the answer's `paymentUrl`. */
    payOnline: z.boolean().default(false),
    /** The delivery fee the customer agreed to; refused if it is a different one by now. */
    deliveryFeeMinor: z.number().int().min(0).nullish(),
  })
  .refine(needsAddress, addressRule)
  .refine((order) => order.customer.email !== null, {
    message: 'Enter an email for order updates',
    path: ['customer', 'email'],
  });
export type PublicOrderBody = z.input<typeof publicOrderBody>;

export const transitionBody = z.object({
  to: z.enum(ORDER_STATUSES),
  /** Shown in the history; expected when rejecting or cancelling. */
  reason: text(300),
});
export type TransitionBody = z.input<typeof transitionBody>;

export const prepTimeBody = z.object({ minutes: z.number().int().min(1).max(240) });
export type PrepTimeBody = z.input<typeof prepTimeBody>;

export const orderSettingsBody = z.object({
  /** Accept new orders without anyone tapping Accept. */
  autoAccept: z.boolean(),
  /** Orders still not accepted after this are rejected automatically. */
  acceptTimeoutMinutes: z.number().int().min(1).max(60),
});
export type OrderSettingsBody = z.input<typeof orderSettingsBody>;

export const listOrdersQuery = z.object({
  branchId: z.uuid().optional(),
  /** One status, or several separated by commas; `active` means every in-progress one. */
  status: z.string().optional(),
  channel: z.string().max(60).optional(),
  /** Order number, customer name, phone or email. */
  q: z.string().trim().max(100).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListOrdersQuery = z.input<typeof listOrdersQuery>;

// ---------------------------------------------------------------------------------- responses

export interface OrderLineOption {
  id: string;
  groupName: string;
  name: string;
  priceDeltaMinor: number;
}

export interface OrderLine {
  itemId: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
  options: OrderLineOption[];
  notes: string | null;
}

export interface DeliveryAddress extends Address {
  location: GeoPoint;
  instructions: string | null;
}

export interface Order {
  id: string;
  /** Per branch, counting up: shown as "#1042". */
  number: number;
  organizationId: string;
  branchId: string;
  channel: OrderChannel;
  status: OrderStatus;
  fulfillment: Fulfillment;
  customer: Customer;
  deliveryAddress: DeliveryAddress | null;
  notes: string | null;
  items: OrderLine[];
  currency: string;
  subtotalMinor: number;
  /** Paid online on top of the food; it goes to Dishpatch, the rest to the restaurant. */
  deliveryFeeMinor: number;
  totalMinor: number;
  paymentStatus: PaymentStatus;
  /** Minutes from acceptance to ready; the kitchen can adjust it. */
  prepTimeMinutes: number;
  /** While received: rejected automatically after this. */
  acceptBy: string | null;
  acceptedAt: string | null;
  /** Expected ready time once accepted; the actual time once ready. */
  readyAt: string | null;
  externalRef: string | null;
  menuVersion: number;
  /** Delivery orders once dispatch has them (logistics-service). */
  delivery: OrderDelivery | null;
  createdAt: string;
  updatedAt: string;
}

/** What the restaurant sees of the delivery: who's coming and when. */
export interface OrderDelivery {
  status: DeliveryStatus;
  courier: { name: string; phone: string | null; vehicle: Vehicle } | null;
  /** When the courier should reach the restaurant. */
  pickupEtaAt: string | null;
  dropoffEtaAt: string | null;
  /** No courier found in time; dispatch keeps trying. */
  unassignable: boolean;
  /** For the customer's tracking page (/track/<token>). */
  trackingToken: string | null;
}

export type OrderActorKind = 'user' | 'api_key' | 'customer' | 'system';

export interface OrderHistoryEntry {
  id: string;
  /** Null for the order being placed. */
  from: OrderStatus | null;
  to: OrderStatus;
  /** E.g. a rejection reason, or "Prep time 20 → 30 min". */
  note: string | null;
  actor: { kind: OrderActorKind; id: string | null; name: string | null };
  at: string;
}

export interface OrderDetail extends Order {
  history: OrderHistoryEntry[];
}

export interface OrderPage {
  orders: Order[];
  /** Pass as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

export interface OrderSettings extends z.output<typeof orderSettingsBody> {
  branchId: string;
}

/** What the order stream sends (Server-Sent Events, `event: order`). */
export interface OrderStreamEvent {
  order: Order;
}

export interface PlacedOrder {
  id: string;
  number: number;
  status: OrderStatus;
  totalMinor: number;
  currency: string;
  /** Where to pay for it; the restaurant gets the order once it's paid. Null: nothing to pay now. */
  paymentUrl: string | null;
}

/**
 * What a customer paying online pays for delivery: a base plus an amount per started kilometre of
 * estimated road distance. In the order's currency.
 */
export const DELIVERY_FEE = { baseMinor: 199, perKmMinor: 75 } as const;

/** Roads are longer than the straight line, by about this much in a city. */
const ROAD_FACTOR = 1.35;

export const roadKmFor = (straightKm: number) => straightKm * ROAD_FACTOR;

export const deliveryFeeFor = (straightKm: number) =>
  DELIVERY_FEE.baseMinor + Math.ceil(roadKmFor(straightKm)) * DELIVERY_FEE.perKmMinor;

/** Where to deliver: the pin on the map, or an address to look up. */
export const deliveryQuoteBody = z
  .object({ location: geoPointSchema.optional(), address: addressSchema.optional() })
  .refine((body) => body.location || body.address, 'Send a location or an address');
export type DeliveryQuoteBody = z.input<typeof deliveryQuoteBody>;

export interface DeliveryQuote {
  /** Estimated by road: what the fee is based on. */
  distanceKm: number;
  feeMinor: number;
}

/** Whether customers can pay this restaurant online: it has connected its Stripe account. */
export interface PaymentOptions {
  online: boolean;
}

/** What someone coming back from the payment page sees; its token is the permission. */
export interface OrderPayment {
  orderId: string;
  orderNumber: number;
  orderStatus: OrderStatus;
  branchId: string;
  restaurantName: string | null;
  totalMinor: number;
  currency: string;
  status: PaymentStatus;
  /** Where to pay, while it's pending. */
  paymentUrl: string | null;
}

/** The internal branch lookup order-service uses (merchant `/internal/branches/:id`). */
export interface BranchLookup {
  id: string;
  organizationId: string;
  /** The restaurant's name. */
  organizationName: string;
  name: string;
  timezone: string;
  active: boolean;
  location: GeoPoint;
  deliveryRadiusKm: number;
  /** The restaurant's own Stripe account, once it can take payments. */
  stripeAccountId?: string | null;
  /** For couriers collecting orders. */
  address?: {
    line1: string;
    line2: string | null;
    city: string;
    postalCode: string | null;
    country: string;
  };
  phone?: string | null;
}

/** A signed-in customer's own orders (storefront "Your orders"). */
export const customerOrdersQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type CustomerOrdersQuery = z.input<typeof customerOrdersQuery>;

/** An order as its customer sees it: what, where from, and how it is going. */
export interface CustomerOrder {
  id: string;
  number: number;
  restaurantName: string | null;
  branchId: string;
  branchName: string | null;
  status: OrderStatus;
  fulfillment: Fulfillment;
  deliveryAddress: DeliveryAddress | null;
  notes: string | null;
  items: OrderLine[];
  currency: string;
  /** Part of the total. */
  deliveryFeeMinor: number;
  totalMinor: number;
  /** Expected ready time once accepted; the actual time once ready. */
  readyAt: string | null;
  createdAt: string;
  /** Status changes in order; `reason` only for rejections, cancellations and failures. */
  timeline: { status: OrderStatus; at: string; reason: string | null }[];
  /** Delivery orders under way: opens the live tracking page (/track/<token>). */
  trackingToken: string | null;
  /** The customer's review of the restaurant (one, whichever order it was for), once received. */
  review: OrderReview | null;
  /** Whether it can be reviewed (or the review changed): delivered or collected. */
  reviewable: boolean;
  /** The Dishpatch courier who brought it (first name), and the rating given; else null. */
  courier: { name: string; rating: number | null } | null;
  paymentStatus: PaymentStatus;
  /** While payment is pending: opens the storefront's payment page (/pay/<token>). */
  paymentToken: string | null;
}

export interface CustomerOrderPage {
  orders: CustomerOrder[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------------------------
// Reviews: a customer rates the restaurant (with an optional written review) and the dishes of an
// order they received. One review per restaurant (guests: per order); it can be changed later, from
// any order there.
// ---------------------------------------------------------------------------------------------

const stars = z
  .number({ error: 'Pick a rating' })
  .int()
  .min(1, 'Pick a rating')
  .max(5, 'Pick a rating');

export const reviewBody = z.object({
  rating: stars,
  comment: z
    .string()
    .trim()
    .max(1000, 'Keep it under 1000 characters')
    .nullish()
    .transform((value) => value || null),
  dishes: z
    .array(z.object({ itemId: z.uuid(), rating: stars }))
    .max(100)
    .default([])
    .refine((dishes) => new Set(dishes.map((d) => d.itemId)).size === dishes.length, {
      message: 'Rate each dish once',
    }),
});
export type ReviewBody = z.input<typeof reviewBody>;

/** A signed-in customer's review of an order they received. */
export const customerReviewBody = reviewBody.safeExtend({
  /** Of the courier who brought this order; left as it is when absent. Never shown publicly. */
  courierRating: stars.optional(),
});
export type CustomerReviewBody = z.input<typeof customerReviewBody>;

/** A review from the link in the "delivered" email: no account needed. */
export const linkReviewBody = reviewBody.safeExtend({
  /** The courier's rating isn't shown publicly; it counts towards their average. */
  courierRating: stars.nullish().transform((value) => value ?? null),
});
export type LinkReviewBody = z.input<typeof linkReviewBody>;

/** What the review page shows. */
export interface ReviewInvitation {
  orderNumber: number;
  restaurantName: string | null;
  dishes: { itemId: string; name: string }[];
  /** First name of the Dishpatch courier who brought it; null when there was none. */
  courierName: string | null;
  /** The name the review is published under, e.g. "Cara D.". */
  author: string;
  review: (OrderReview & { courierRating: number | null }) | null;
  reviewable: boolean;
}

export interface OrderReview {
  rating: number;
  comment: string | null;
  dishes: { itemId: string; name: string; rating: number }[];
  createdAt: string;
  updatedAt: string;
}

export interface RatingSummary {
  /** Mean of the ratings, one decimal. */
  average: number;
  count: number;
}

/** A review as anyone sees it: the author is a first name and initial. */
export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  author: string;
  branchName: string | null;
  /** Dishes from the order the author rated, best first. */
  dishes: { name: string; rating: number }[];
  createdAt: string;
}

export const restaurantReviewsQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  /** Only reviews with a written comment. */
  withComments: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type RestaurantReviewsQuery = z.input<typeof restaurantReviewsQuery>;

export interface RestaurantReviews {
  /** null until the restaurant has a rating. */
  summary: (RatingSummary & { distribution: [number, number, number, number, number] }) | null;
  /** By menu item id. */
  dishes: Record<string, RatingSummary>;
  reviews: PublicReview[];
  nextCursor: string | null;
}

export const restaurantRatingsQuery = z.object({
  ids: z
    .string()
    .max(50 * 37)
    .transform((value) => [...new Set(value.split(',').filter(Boolean))])
    .pipe(z.array(z.uuid()).max(50)),
});
export type RestaurantRatingsQuery = z.input<typeof restaurantRatingsQuery>;

/** Restaurant (organization) ratings by id; restaurants without one are left out. */
export interface RestaurantRatings {
  ratings: Record<string, RatingSummary>;
}
