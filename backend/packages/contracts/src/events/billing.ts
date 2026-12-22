import { z } from 'zod';
import { PLAN_IDS, SUBSCRIPTION_STATUSES } from '../api/billing.js';
import { defineEvent } from '../envelope.js';

export const subscriptionCreated = defineEvent(
  'subscription.created',
  1,
  z.object({ organizationId: z.string(), plan: z.enum(PLAN_IDS) }),
);

/** The plan or its payment status changed (a downgrade: when it takes effect). */
export const subscriptionChanged = defineEvent(
  'subscription.changed',
  1,
  z.object({
    organizationId: z.string(),
    previousPlan: z.enum(PLAN_IDS),
    plan: z.enum(PLAN_IDS),
    previousStatus: z.enum(SUBSCRIPTION_STATUSES),
    status: z.enum(SUBSCRIPTION_STATUSES),
  }),
);

/** A completed delivery entered the usage ledger. Whether the plan covers it is known at invoicing. */
export const usageRecorded = defineEvent(
  'usage.recorded',
  1,
  z.object({
    organizationId: z.string(),
    branchId: z.string(),
    deliveryId: z.string(),
    orderId: z.string(),
    completedAt: z.string(),
    feeMinor: z.number().int(),
    surchargeMinor: z.number().int(),
    currency: z.string(),
  }),
);

const invoiceRef = {
  organizationId: z.string(),
  invoiceId: z.string(),
  /** As printed, e.g. DP-000042. */
  number: z.string(),
  totalMinor: z.number().int(),
  currency: z.string(),
  organizationName: z.string(),
  /** The owners' addresses. */
  billingEmails: z.array(z.string()),
};

export const invoiceIssued = defineEvent(
  'invoice.issued',
  1,
  z.object({
    ...invoiceRef,
    periodStart: z.string(),
    periodEnd: z.string(),
    /** The card it will be charged to, e.g. "Visa •••• 4242"; null when there is none. */
    card: z.string().nullable(),
  }),
);

export const paymentSucceeded = defineEvent(
  'payment.succeeded',
  1,
  z.object({ ...invoiceRef, paidAt: z.string() }),
);

export const paymentFailed = defineEvent(
  'payment.failed',
  1,
  z.object({
    ...invoiceRef,
    reason: z.string(),
    /** Failures so far, this one included. */
    attempt: z.number().int(),
    /** Null: that was the last automatic try. */
    nextAttemptAt: z.string().nullable(),
  }),
);
