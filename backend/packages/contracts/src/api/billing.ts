import { z } from 'zod';

/**
 * Billing (merchant-service → billing): plans, invoices and payments. Invoices are for the plan
 * only: customers pay for deliveries (see DELIVERY_FEE). Money is in the
 * minor unit of BILLING_CURRENCY; months are calendar months in UTC, invoiced when they end.
 */

export const BILLING_CURRENCY = 'USD';

export const PLAN_IDS = ['starter', 'growth', 'scale'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface Plan {
  id: PlanId;
  name: string;
  summary: string;
  /** Per calendar month. */
  priceMinor: number;
  /** Null: no limit. */
  branchLimit: number | null;
  menuItemLimit: number | null;
  analytics: 'basic' | 'advanced';
  apiRequestsPerMinute: number;
}

/** Cheapest first: moving right is an upgrade. */
export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    summary: 'No monthly fee: everything a small restaurant needs to start.',
    priceMinor: 0,
    branchLimit: 2,
    menuItemLimit: 100,
    analytics: 'basic',
    apiRequestsPerMinute: 600,
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    summary: 'For busy restaurants with a steady flow of deliveries.',
    priceMinor: 9900,
    branchLimit: 5,
    menuItemLimit: 500,
    analytics: 'advanced',
    apiRequestsPerMinute: 1200,
  },
  scale: {
    id: 'scale',
    name: 'Scale',
    summary: 'For groups with many branches and high volume.',
    priceMinor: 29900,
    branchLimit: null,
    menuItemLimit: null,
    analytics: 'advanced',
    apiRequestsPerMinute: 3000,
  },
};

export const isUpgrade = (from: PlanId, to: PlanId) =>
  PLAN_IDS.indexOf(to) > PLAN_IDS.indexOf(from);

/**
 * `past_due`: a payment failed and is being retried. `unpaid`: every retry failed; the plan's
 * extras are off until the invoices are paid (orders and deliveries always keep going).
 */
export const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'unpaid'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** What an organization may use, for merchant-service's modules, the gateway and other services. */
export interface Entitlements {
  plan: PlanId;
  status: SubscriptionStatus;
  branchLimit: number | null;
  menuItemLimit: number | null;
  analytics: Plan['analytics'];
  apiRequestsPerMinute: number;
}

export function entitlementsOf(plan: PlanId, status: SubscriptionStatus): Entitlements {
  const { branchLimit, menuItemLimit, analytics, apiRequestsPerMinute } =
    PLANS[status === 'unpaid' ? 'starter' : plan];
  return { plan, status, branchLimit, menuItemLimit, analytics, apiRequestsPerMinute };
}

export const changePlanBody = z.object({ plan: z.enum(PLAN_IDS) });
export type ChangePlanBody = z.input<typeof changePlanBody>;

export const confirmCheckoutBody = z.object({ sessionId: z.string().min(1).max(255) });

/** Where to send the browser: a page hosted by Stripe. */
export interface CheckoutLink {
  url: string;
}

/**
 * The restaurant's own Stripe account, where its customers' payments go. `off`: this server has no
 * Stripe. `incomplete`: Stripe still needs details. `review`: Stripe is checking them.
 */
export interface PayoutAccount {
  status: 'off' | 'none' | 'incomplete' | 'review' | 'ready';
  /** Stripe's id for it (acct_…), once there is one. */
  accountId: string | null;
  /** What Stripe is still asking for, in its own terms (e.g. "individual.id_number"). */
  needs: string[];
  /** Why Stripe refused something that was sent. */
  problems: string[];
  /** Whether Stripe pays the balance out to their bank. */
  payoutsReady: boolean;
  /** Their own Stripe dashboard. */
  dashboardUrl: string | null;
}

export interface PaymentCard {
  /** As Stripe names it, e.g. "visa". */
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

/** Only `subscription` on new invoices; the others are on old ones. */
export const INVOICE_LINE_KINDS = [
  'subscription',
  'included_deliveries',
  'deliveries',
  'distance_surcharge',
  'zone_surcharge',
] as const;
export type InvoiceLineKind = (typeof INVOICE_LINE_KINDS)[number];

export interface InvoiceLine {
  kind: InvoiceLineKind;
  description: string;
  quantity: number;
  unitMinor: number;
  amountMinor: number;
}

export interface BillingOverview {
  plan: PlanId;
  /** Takes over when the current period ends. */
  pendingPlan: PlanId | null;
  status: SubscriptionStatus;
  periodStart: string;
  periodEnd: string;
  /** Completed this period. */
  deliveries: number;
  /** The next invoice if nothing more happened this period. */
  estimate: { lines: InvoiceLine[]; totalMinor: number };
  currency: string;
  card: PaymentCard | null;
  /** False when no payment provider is set up: invoices are issued but not charged. */
  paymentsEnabled: boolean;
  /** What open, failed invoices add up to. */
  overdueMinor: number;
}

export interface InvoiceSummary {
  id: string;
  /** e.g. DP-000042 */
  number: string;
  status: 'open' | 'paid';
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  paidAt: string | null;
  totalMinor: number;
  currency: string;
  /** Payment attempts that failed. */
  failures: number;
  nextAttemptAt: string | null;
}

export interface BilledDelivery {
  deliveryId: string;
  orderId: string;
  branchId: string;
  completedAt: string;
  distanceKm: number;
  surchargeMinor: number;
}

export interface InvoicePayment {
  status: 'pending' | 'succeeded' | 'failed';
  card: string | null;
  error: string | null;
  at: string;
}

export interface InvoiceDetail extends InvoiceSummary {
  billedTo: string;
  lines: InvoiceLine[];
  /** Every delivery on it, oldest first. */
  deliveries: BilledDelivery[];
  payments: InvoicePayment[];
}
