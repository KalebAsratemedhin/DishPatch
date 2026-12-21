import { z } from 'zod';
import { defineEvent } from '../envelope.js';

/**
 * The catalog changed (categories, items, modifiers, prices or currency). Edits are live at once;
 * `version` increases with every change so consumers can tell which menu an order was priced on.
 */
export const menuPublished = defineEvent(
  'menu.published',
  1,
  z.object({ organizationId: z.string(), version: z.number().int(), currency: z.string() }),
);

/** An item was taken off or put back: everywhere (`branchId` null) or at one branch. */
export const itemAvailabilityChanged = defineEvent(
  'item.availability_changed',
  1,
  z.object({
    organizationId: z.string(),
    branchId: z.string().nullable(),
    itemId: z.string(),
    available: z.boolean(),
    unavailableUntil: z.string().nullable(),
  }),
);

/** An item's price changed: the catalog price (`branchId` null) or one branch's override. */
export const itemPriceChanged = defineEvent(
  'item.price_changed',
  1,
  z.object({
    organizationId: z.string(),
    branchId: z.string().nullable(),
    itemId: z.string(),
    currency: z.string(),
    /** Null when a branch override was removed (the catalog price applies again). */
    priceMinor: z.number().int().nullable(),
    previousPriceMinor: z.number().int().nullable(),
  }),
);
