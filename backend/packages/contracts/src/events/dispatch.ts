import { z } from 'zod';
import { DELIVERY_STATUSES, FAILURE_REASONS } from '../api/dispatch.js';
import { VEHICLES } from '../api/logistics.js';
import { defineEvent } from '../envelope.js';

const ref = {
  deliveryId: z.string(),
  orderId: z.string(),
  organizationId: z.string(),
  branchId: z.string(),
};

export const deliveryCreated = defineEvent(
  'delivery.created',
  1,
  z.object({
    ...ref,
    zoneId: z.string().nullable(),
    zoneName: z.string().nullish(),
    zoneTimezone: z.string().nullish(),
    readyAt: z.string(),
    /** The customer's tracking link (a secret: whoever has it can follow the delivery). */
    trackingToken: z.string().nullish(),
  }),
);

export const deliveryOffered = defineEvent(
  'delivery.offered',
  1,
  z.object({
    ...ref,
    courierId: z.string(),
    expiresAt: z.string(),
    attempt: z.number().int(),
    score: z.number(),
  }),
);

export const deliveryAssigned = defineEvent(
  'delivery.assigned',
  1,
  z.object({
    ...ref,
    courierId: z.string(),
    courierName: z.string(),
    courierPhone: z.string(),
    vehicle: z.enum(VEHICLES),
    pickupEtaAt: z.string().nullable(),
    dropoffEtaAt: z.string().nullable(),
    /** Assigned by ops rather than accepted from an offer. */
    manual: z.boolean(),
  }),
);

export const deliveryPickedUp = defineEvent(
  'delivery.picked_up',
  1,
  z.object({
    ...ref,
    courierId: z.string(),
    courierName: z.string(),
    at: z.string(),
    dropoffEtaAt: z.string().nullable(),
  }),
);

export const deliveryCompleted = defineEvent(
  'delivery.completed',
  1,
  z.object({
    ...ref,
    courierId: z.string(),
    courierName: z.string(),
    at: z.string(),
    hasProof: z.boolean(),
    /** Pickup to drop-off, for billing and analytics. */
    durationSeconds: z.number().int().nullable(),
    distanceKm: z.number(),
    /** The zone it was in, and what that zone adds to the price (billing). */
    zoneName: z.string().nullish(),
    zoneSurchargeMinor: z.number().int().min(0).nullish(),
  }),
);

export const deliveryFailed = defineEvent(
  'delivery.failed',
  1,
  z.object({
    ...ref,
    courierId: z.string().nullable(),
    courierName: z.string().nullable(),
    reason: z.enum(FAILURE_REASONS),
    note: z.string().nullable(),
  }),
);

/** No courier took it within the SLA: ops are alerted and the restaurant told. */
export const deliveryUnassignable = defineEvent(
  'delivery.unassignable',
  1,
  z.object({ ...ref, readyAt: z.string(), attempts: z.number().int() }),
);

/** Every status change, including the ones with their own event. */
export const deliveryStatusChanged = defineEvent(
  'delivery.status_changed',
  1,
  z.object({
    ...ref,
    from: z.enum(DELIVERY_STATUSES).nullable(),
    to: z.enum(DELIVERY_STATUSES),
    courierId: z.string().nullable(),
    at: z.string(),
  }),
);

/** The live ETA moved by a minute or more (recalculated from the courier's position). */
export const etaUpdated = defineEvent(
  'eta.updated',
  1,
  z.object({
    ...ref,
    pickupEtaAt: z.string().nullable(),
    dropoffEtaAt: z.string().nullable(),
  }),
);
