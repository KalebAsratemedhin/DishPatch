import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Customer emails (insights-service → notifications).
// ---------------------------------------------------------------------------------------------

export const MESSAGE_KINDS = [
  /** The restaurant accepted the order (with the tracking link, for deliveries). */
  'order_accepted',
  /** Pickup orders: come and collect it. */
  'order_ready',
  'on_the_way',
  'delivered',
  /** Rejected, cancelled or couldn't be delivered. */
  'order_problem',
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** The ones a restaurant can turn off. Customers always hear about a problem with their order. */
export const OPTIONAL_MESSAGE_KINDS = [
  'order_accepted',
  'order_ready',
  'on_the_way',
  'delivered',
] as const satisfies readonly MessageKind[];
export type OptionalMessageKind = (typeof OPTIONAL_MESSAGE_KINDS)[number];

export const MESSAGE_STATUSES = [
  'queued',
  'sending',
  /** Handed to the email provider. */
  'sent',
  /** The provider says it reached the inbox. */
  'delivered',
  /** The address refused it. */
  'bounced',
  /** Gave up after several attempts. */
  'failed',
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Empty means none. */
const optionalText = <T extends z.ZodType<string>>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), schema.nullable());

export const notificationSettingsBody = z.object({
  enabled: z.object({
    order_accepted: z.boolean(),
    order_ready: z.boolean(),
    on_the_way: z.boolean(),
    delivered: z.boolean(),
  }),
  /** Buttons and accents, e.g. "#b84a2b". */
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #b84a2b'),
  /** Shown at the top of emails instead of the restaurant's name. */
  logoUrl: optionalText(
    z
      .string()
      .trim()
      .max(500)
      .refine((v) => /^https:\/\/\S+$/.test(v) && URL.canParse(v), 'Use an https:// link'),
  ),
  /** Where customers' replies go. */
  replyTo: optionalText(z.string().trim().max(254).pipe(z.email('Enter a valid email'))),
  /** A line at the end of every email. */
  signature: optionalText(z.string().trim().max(300)),
});
export type NotificationSettings = z.output<typeof notificationSettingsBody>;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: { order_accepted: true, order_ready: true, on_the_way: true, delivered: true },
  accentColor: '#b84a2b',
  logoUrl: null,
  replyTo: null,
  signature: null,
};

/** Shows an email with unsaved settings. */
export const emailPreviewBody = z.object({
  kind: z.enum(MESSAGE_KINDS),
  settings: notificationSettingsBody,
  organizationName: z.string().trim().min(1).max(200),
});
export type EmailPreviewBody = z.input<typeof emailPreviewBody>;
export interface EmailPreview {
  subject: string;
  html: string;
}

/** One email in the send log. */
export interface CustomerMessage {
  id: string;
  orderId: string;
  orderNumber: number;
  branchId: string;
  kind: MessageKind;
  to: string;
  status: MessageStatus;
  attempts: number;
  /** Why it bounced, or the last failed attempt. */
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

export const listMessagesQuery = z.object({
  orderId: z.uuid().optional(),
  /** Only bounced and failed ones. */
  problems: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListMessagesQuery = z.input<typeof listMessagesQuery>;

// ---------------------------------------------------------------------------------------------
// In-app notifications, for a restaurant's members or for Dishpatch ops.
// ---------------------------------------------------------------------------------------------

export const ALERT_KINDS = [
  'order_missed',
  'no_courier',
  'delivery_failed',
  'email_undelivered',
  'payment_failed',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export interface AppNotification {
  id: string;
  kind: AlertKind;
  title: string;
  body: string;
  orderId: string | null;
  deliveryId: string | null;
  createdAt: string;
  read: boolean;
}

export interface NotificationFeed {
  notifications: AppNotification[];
  unread: number;
}
