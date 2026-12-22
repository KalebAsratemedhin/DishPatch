import { BILLING_CURRENCY, createEvent, invoiceIssued, type PlanId } from '@dishpatch/contracts';
import type { Invoice, Subscription } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import type { BillingDeps } from './deps.js';
import { cardLabel, invoiceNumber } from './mappers.js';
import { invoiceLines, monthOf } from './pricing.js';
import { billingMeta, lockSubscription, switchPlan, type Tx } from './subscriptions.js';

/** Deliveries finished just before midnight may still be on their way here. */
const GRACE_MS = 60 * 60_000;
/** Stripe can't charge less than $0.50; so little is not worth an invoice. */
const MIN_INVOICE_MINOR = 50;
const BATCH = 50;

/** Everything an invoice event says about the invoice and who gets it. */
export async function invoiceRef(organizations: BillingDeps['organizations'], invoice: Invoice) {
  const contact = await organizations.contact(invoice.organizationId);
  return {
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    number: invoiceNumber(invoice.number),
    totalMinor: invoice.totalMinor,
    currency: invoice.currency,
    organizationName: invoice.billedTo,
    billingEmails: contact?.ownerEmails ?? [],
  };
}

/** What the running period adds up to so far. */
export async function currentCharges(
  tx: Pick<Tx, 'planPeriod' | 'usageRecord'>,
  subscription: Subscription,
) {
  const { organizationId, periodStart, periodEnd } = subscription;
  const [plans, usage] = await Promise.all([
    tx.planPeriod.findMany({
      where: {
        organizationId,
        startsAt: { lt: periodEnd },
        OR: [{ endsAt: null }, { endsAt: { gt: periodStart } }],
      },
      orderBy: { startsAt: 'asc' },
    }),
    // Also deliveries reported after their own month was invoiced.
    tx.usageRecord.findMany({
      where: { organizationId, invoiceId: null, completedAt: { lt: periodEnd } },
      orderBy: { completedAt: 'asc' },
    }),
  ]);
  return { plans, usage, ...invoiceLines({ plans, usage, start: periodStart, end: periodEnd }) };
}

/** Closes months that have ended: an invoice for each, and waiting downgrades take over. */
export function createInvoicing({
  db,
  events,
  logger,
  payments,
  organizations,
  entitlementsCache,
  now,
}: BillingDeps & { now: () => Date }) {
  /** Invoices the subscription's period (which has ended) and starts the next one. */
  async function closePeriod(tx: Tx, subscription: Subscription): Promise<Subscription> {
    const { organizationId, periodStart, periodEnd } = subscription;
    const { lines, usage, totalMinor } = await currentCharges(tx, subscription);
    if (totalMinor >= MIN_INVOICE_MINOR) {
      const contact = await organizations.contact(organizationId);
      const at = now();
      const invoice = await tx.invoice.create({
        data: {
          organizationId,
          billedTo: contact?.name ?? 'Restaurant',
          periodStart,
          periodEnd,
          currency: BILLING_CURRENCY,
          totalMinor,
          issuedAt: at,
          nextAttemptAt: at,
          lines: { create: lines.map((line, position) => ({ ...line, position })) },
        },
      });
      await tx.usageRecord.updateMany({
        where: { deliveryId: { in: usage.map((u) => u.deliveryId) } },
        data: { invoiceId: invoice.id },
      });
      await addToOutbox(tx, [
        createEvent(
          invoiceIssued,
          {
            ...(await invoiceRef(organizations, invoice)),
            periodStart: periodStart.toISOString(),
            periodEnd: periodEnd.toISOString(),
            card: payments.enabled ? cardLabel(subscription) : null,
          },
          billingMeta(organizationId),
        ),
      ]);
    }
    const next = await tx.subscription.update({
      where: { organizationId },
      data: { periodStart: periodEnd, periodEnd: monthOf(periodEnd).end },
    });
    return next.pendingPlan ? switchPlan(tx, next, next.pendingPlan as PlanId, periodEnd) : next;
  }

  /** Closes every period that ended by `before`: several, after a long sleep. */
  async function closeEnded(tx: Tx, subscription: Subscription, before: Date) {
    let current = subscription;
    while (current.periodEnd <= before) current = await closePeriod(tx, current);
    return current;
  }

  return {
    closeEnded,

    /** Invoices every organization whose month is over. Returns how many were handled. */
    async run(): Promise<number> {
      let done = 0;
      let after: string | undefined;
      for (;;) {
        const before = new Date(now().getTime() - GRACE_MS);
        const due = await db.subscription.findMany({
          where: {
            periodEnd: { lte: before },
            ...(after ? { organizationId: { gt: after } } : {}),
          },
          select: { organizationId: true },
          orderBy: { organizationId: 'asc' },
          take: BATCH,
        });
        for (const { organizationId } of due) {
          after = organizationId;
          try {
            await db.$transaction(async (tx) => {
              await closeEnded(tx, await lockSubscription(tx, organizationId, now()), before);
            });
            await entitlementsCache.forget(organizationId);
            done += 1;
          } catch (err) {
            // One organization's trouble must not hold up the others' invoices.
            logger.error({ err, organizationId }, 'Could not invoice');
          }
        }
        if (due.length < BATCH) break;
      }
      if (done > 0) events.notify();
      return done;
    },
  };
}
