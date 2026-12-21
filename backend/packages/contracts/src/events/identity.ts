import { z } from 'zod';
import { defineEvent } from '../envelope.js';

export const userRegistered = defineEvent(
  'user.registered',
  1,
  z.object({ userId: z.string(), email: z.string(), name: z.string() }),
);

/** A storefront customer closed their account: services drop or anonymise what they keep. */
export const customerDeleted = defineEvent(
  'customer.deleted',
  1,
  z.object({ customerId: z.string() }),
);
