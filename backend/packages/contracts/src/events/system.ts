import { z } from 'zod';
import { defineEvent } from '../envelope.js';

/** Diagnostic event used to verify the messaging pipeline end to end. */
export const systemPing = defineEvent(
  'system.ping',
  1,
  z.object({
    message: z.string().min(1),
  }),
);
