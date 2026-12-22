import { z } from 'zod';
import { AVAILABILITIES, VEHICLES } from '../api/logistics.js';
import { defineEvent } from '../envelope.js';

export const courierActivated = defineEvent(
  'courier.activated',
  1,
  z.object({
    courierId: z.string(),
    userId: z.string(),
    zoneId: z.string(),
    vehicle: z.enum(VEHICLES),
    /** True when a suspended courier was reinstated. */
    reinstated: z.boolean(),
  }),
);

export const courierSuspended = defineEvent(
  'courier.suspended',
  1,
  z.object({ courierId: z.string(), userId: z.string(), reason: z.string().nullable() }),
);

export const courierAvailabilityChanged = defineEvent(
  'courier.availability_changed',
  1,
  z.object({
    courierId: z.string(),
    zoneId: z.string(),
    from: z.enum(AVAILABILITIES),
    to: z.enum(AVAILABILITIES),
    shiftId: z.string().nullable(),
  }),
);

export const shiftPublished = defineEvent(
  'shift.published',
  1,
  z.object({
    shiftId: z.string(),
    zoneId: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    capacity: z.number(),
  }),
);

/** A courier clocked in to a shift. */
export const shiftStarted = defineEvent(
  'shift.started',
  1,
  z.object({
    shiftId: z.string(),
    courierId: z.string(),
    zoneId: z.string(),
    zoneName: z.string().nullish(),
    zoneTimezone: z.string().nullish(),
    at: z.string(),
  }),
);

/** A courier clocked out (or was clocked out after the shift ended). */
export const shiftEnded = defineEvent(
  'shift.ended',
  1,
  z.object({
    shiftId: z.string(),
    courierId: z.string(),
    zoneId: z.string(),
    at: z.string(),
    automatic: z.boolean(),
  }),
);
