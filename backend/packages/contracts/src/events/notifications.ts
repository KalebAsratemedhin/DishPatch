import { z } from 'zod';
import { MESSAGE_KINDS } from '../api/notifications.js';
import { defineEvent } from '../envelope.js';

const ref = {
  messageId: z.string(),
  orderId: z.string(),
  organizationId: z.string(),
  branchId: z.string(),
  channel: z.enum(['email']),
  kind: z.enum(MESSAGE_KINDS),
};

export const notificationSent = defineEvent('notification.sent', 1, z.object(ref));

/** Given up on after retries, or refused by the recipient's mail server. */
export const notificationFailed = defineEvent(
  'notification.failed',
  1,
  z.object({ ...ref, reason: z.string().nullable() }),
);
