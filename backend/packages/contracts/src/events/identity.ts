import { z } from 'zod';
import { defineEvent } from '../envelope.js';

export const userRegistered = defineEvent(
  'user.registered',
  1,
  z.object({ userId: z.string(), email: z.string(), name: z.string() }),
);
