import { AppError, ConflictError, NotFoundError } from '@dishpatch/common';
import {
  createEvent,
  paymentFailed,
  paymentSucceeded,
  type SubscriptionStatus,
} from '@dishpatch/contracts';
import type { Invoice, Subscription } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import {
  CHECKOUT_ID_PLACEHOLDER,
  type ChargeResult,
  type Checkout,
  type PaymentNotice,
  type SavedCard,
} from '../../infra/payments.js';
import type { BillingDeps } from './deps.js';
import { invoiceRef } from './invoicing.js';
import { cardLabel, invoiceNumber } from './mappers.js';
import { billingMeta, lockSubscription, setStatus, type Tx } from './subscriptions.js';

const DAY = 86_400_000;
/** After a failed charge, try again after 3, then 5, then 7 days; then the plan is `unpaid`. */
export const RETRY_DAYS = [3, 5, 7];
/** A try whose outcome we never learned (crash, Stripe down) is repeated after this. */
const LEASE_MS = 10 * 60_000;
/** The bank is still deciding: ask again later (a webhook usually comes first). */
const PROCESSING_MS = 60 * 60_000;
/** Someone may be typing their card on the payment page: leave them this long. */
const CHECKOUT_MS = 30 * 60_000;
const BATCH = 50;

const labelOf = (invoice: Invoice) => `Dishpatch invoice ${invoiceNumber(invoice.number)}`;

/** Paying invoices: the saved card with retries (dunning), or by hand on Stripe's page. */
export function createCollection({
  db,
  events,
  logger,
  payments,
  organizations,
  entitlementsCache,
  appUrl,
  now,
}: BillingDeps & { now: () => Date }) {
  const returnUrl = `${appUrl.replace(/\/$/, '')}/dashboard/billing?checkout=${CHECKOUT_ID_PLACEHOLDER}`;

  async function lockInvoice(tx: Tx, id: string): Promise<Invoice | null> {
    await tx.$executeRaw`SELECT 1 FROM "billing"."invoices" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.invoice.findUnique({ where: { id } });
  }

  /** The subscription's status follows from its open invoices. */
  async function refreshStatus(tx: Tx, organizationId: string): Promise<void> {
    const subscription = await lockSubscription(tx, organizationId, now());
    const { _max } = await tx.invoice.aggregate({
      where: { organizationId, status: 'open' },
      _max: { failures: true },
    });
    const failures = _max.failures ?? 0;
    const status: SubscriptionStatus =
      failures === 0 ? 'active' : failures > RETRY_DAYS.length ? 'unpaid' : 'past_due';
    await setStatus(tx, subscription, status);
  }

  async function markFailed(tx: Tx, invoice: Invoice, reason: string): Promise<void> {
    const failures = invoice.failures + 1;
    const days = RETRY_DAYS[failures - 1];
    const nextAttemptAt = days ? new Date(now().getTime() + days * DAY) : null;
    const updated = await tx.invoice.update({
      where: { id: invoice.id },
      data: { failures, nextAttemptAt },
    });
    await addToOutbox(tx, [
      createEvent(
        paymentFailed,
        {
          ...(await invoiceRef(organizations, updated)),
          reason,
          attempt: failures,
          nextAttemptAt: nextAttemptAt?.toISOString() ?? null,
        },
        billingMeta(invoice.organizationId),
      ),
    ]);
    await refreshStatus(tx, invoice.organizationId);
    logger.info({ invoiceId: invoice.id, failures, reason }, 'Invoice payment failed');
  }

  async function markPaid(tx: Tx, invoice: Invoice, intentId: string | null): Promise<void> {
    if (invoice.status === 'paid') {
      // Should not happen (one try at a time); if it does, someone must refund the second.
      logger.error({ invoiceId: invoice.id, intentId }, 'Invoice paid twice');
      return;
    }
    const paidAt = now();
    const updated = await tx.invoice.update({
      where: { id: invoice.id },
      data: { status: 'paid', paidAt, nextAttemptAt: null, checkoutSessionId: null },
    });
    await addToOutbox(tx, [
      createEvent(
        paymentSucceeded,
        { ...(await invoiceRef(organizations, updated)), paidAt: paidAt.toISOString() },
        billingMeta(invoice.organizationId),
      ),
    ]);
    await refreshStatus(tx, invoice.organizationId);
  }

  async function committed(organizationId: string) {
    events.notify();
    await entitlementsCache.forget(organizationId);
  }

  /** Records what became of a charge. Repeats (webhook and answer) change nothing. */
  async function settle(paymentId: string, result: ChargeResult): Promise<void> {
    const payment = await db.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return;
    const organizationId = await db.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, payment.invoiceId);
      const current = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (!invoice || current.status !== 'pending') return null;
      await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: result.status === 'processing' ? 'pending' : result.status,
          intentId: result.intentId,
          error: result.status === 'failed' ? result.reason : null,
        },
      });
      if (result.status === 'succeeded') await markPaid(tx, invoice, result.intentId);
      else if (result.status === 'failed') await markFailed(tx, invoice, result.reason);
      else {
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { nextAttemptAt: new Date(now().getTime() + PROCESSING_MS) },
        });
      }
      return invoice.organizationId;
    });
    if (organizationId) await committed(organizationId);
  }

  /** Makes a card the one future invoices are charged to, unless a newer choice was made. */
  async function useCard(organizationId: string, card: SavedCard, chosenAt: Date): Promise<void> {
    const replaced = await db.$transaction(async (tx) => {
      const s = await lockSubscription(tx, organizationId, now());
      if (s.cardChangedAt && s.cardChangedAt >= chosenAt) return undefined;
      await tx.subscription.update({
        where: { organizationId },
        data: {
          paymentMethodId: card.paymentMethodId,
          cardBrand: card.brand,
          cardLast4: card.last4,
          cardExpMonth: card.expMonth,
          cardExpYear: card.expYear,
          cardChangedAt: chosenAt,
        },
      });
      return s.paymentMethodId;
    });
    if (replaced === undefined) return;
    // Overdue invoices don't wait for their next try.
    await db.invoice.updateMany({
      where: { organizationId, status: 'open', failures: { gt: 0 } },
      data: { nextAttemptAt: now() },
    });
    if (replaced && replaced !== card.paymentMethodId) await detach(replaced);
  }

  /** The card is already unused here, so trouble removing it at Stripe is only logged. */
  const detach = (paymentMethodId: string) =>
    payments
      .removeCard(paymentMethodId)
      .catch((err: unknown) => logger.warn({ err }, 'Could not remove the old card at Stripe'));

  /** Applies a finished Stripe page: saves its card, and settles the invoice it paid. */
  async function applyCheckout(checkout: Checkout): Promise<void> {
    if (checkout.state !== 'complete' || !checkout.customerId) return;
    const subscription = await db.subscription.findUnique({
      where: { stripeCustomerId: checkout.customerId },
    });
    if (!subscription) return;
    const { organizationId } = subscription;

    const { invoiceId, intentId } = checkout;
    if (invoiceId && intentId && checkout.paid) {
      const changed = await db.$transaction(async (tx) => {
        const invoice = await lockInvoice(tx, invoiceId);
        if (!invoice || invoice.organizationId !== organizationId) return false;
        if (await tx.payment.findUnique({ where: { intentId } })) return false;
        await tx.payment.create({
          data: {
            invoiceId,
            intentId,
            status: 'succeeded',
            paymentMethodId: checkout.card?.paymentMethodId ?? null,
            card:
              checkout.card &&
              cardLabel({
                paymentMethodId: checkout.card.paymentMethodId,
                cardBrand: checkout.card.brand,
                cardLast4: checkout.card.last4,
                cardExpMonth: checkout.card.expMonth,
                cardExpYear: checkout.card.expYear,
              }),
            createdAt: now(),
          },
        });
        await markPaid(tx, invoice, intentId);
        return true;
      });
      if (changed) await committed(organizationId);
    }
    if (checkout.card) await useCard(organizationId, checkout.card, checkout.createdAt);
  }

  /**
   * Deals with a payment page opened for the invoice before charging the saved card. True: go
   * ahead (the page can no longer be used).
   */
  async function closeCheckout(invoice: Invoice): Promise<boolean> {
    if (!invoice.checkoutSessionId) return true;
    const checkout = await payments.checkout(invoice.checkoutSessionId);
    if (checkout.state === 'complete') {
      await applyCheckout(checkout);
      if (checkout.paid) return false;
    }
    if (checkout.state === 'open') {
      const until = new Date((invoice.checkoutAt?.getTime() ?? 0) + CHECKOUT_MS);
      if (until > now()) {
        await db.invoice.updateMany({
          where: { id: invoice.id, status: 'open' },
          data: { nextAttemptAt: until },
        });
        return false;
      }
      // Throws if it was completed this very moment: the next pass sees that.
      await payments.expireCheckout(checkout.id);
    }
    return true;
  }

  /** One try at charging the saved card. */
  async function collect(id: string): Promise<void> {
    const found = await db.invoice.findUnique({ where: { id } });
    if (!found || found.status !== 'open' || !(await closeCheckout(found))) return;

    const claimed = await db.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, id);
      const at = now();
      if (
        !invoice ||
        invoice.status !== 'open' ||
        !invoice.nextAttemptAt ||
        invoice.nextAttemptAt > at ||
        invoice.checkoutSessionId !== found.checkoutSessionId
      ) {
        return null;
      }
      const subscription = await lockSubscription(tx, invoice.organizationId, at);
      let payment = await tx.payment.findFirst({ where: { invoiceId: id, status: 'pending' } });
      if (!payment && (!subscription.paymentMethodId || !subscription.stripeCustomerId)) {
        const reason = 'There’s no card on file';
        await tx.payment.create({
          data: { invoiceId: id, status: 'failed', error: reason, createdAt: at },
        });
        await tx.invoice.update({ where: { id }, data: { checkoutSessionId: null } });
        await markFailed(tx, invoice, reason);
        return { organizationId: invoice.organizationId };
      }
      payment ??= await tx.payment.create({
        data: {
          invoiceId: id,
          paymentMethodId: subscription.paymentMethodId,
          card: cardLabel(subscription),
          createdAt: at,
        },
      });
      await tx.invoice.update({
        where: { id },
        data: { nextAttemptAt: new Date(at.getTime() + LEASE_MS), checkoutSessionId: null },
      });
      return { organizationId: invoice.organizationId, invoice, payment, subscription };
    });
    if (!claimed) return;
    if (!claimed.payment) return committed(claimed.organizationId);

    const { invoice, payment, subscription } = claimed;
    await settle(
      payment.id,
      payment.intentId
        ? await payments.chargeResult(payment.intentId)
        : await payments.charge({
            paymentId: payment.id,
            customerId: subscription.stripeCustomerId!,
            paymentMethodId: payment.paymentMethodId!,
            label: labelOf(invoice),
            amountMinor: invoice.totalMinor,
            currency: invoice.currency,
          }),
    );
  }

  /** The organization's Stripe customer, created on first use. */
  async function customerOf(organizationId: string): Promise<string> {
    const s = await db.$transaction((tx) => lockSubscription(tx, organizationId, now()));
    if (s.stripeCustomerId) return s.stripeCustomerId;
    const contact = await organizations.contact(organizationId);
    if (!contact) throw new NotFoundError('Organization not found');
    const id = await payments.createCustomer({
      organizationId,
      name: contact.name,
      email: contact.ownerEmails[0],
    });
    await db.subscription.update({
      where: { organizationId },
      data: { stripeCustomerId: id },
    });
    return id;
  }

  function assertEnabled() {
    if (!payments.enabled) {
      throw new AppError(503, 'PAYMENTS_OFF', 'Card payments aren’t set up on this server yet');
    }
  }

  /** Stripe's trouble isn't a bug here: say so, and let people try again. */
  async function viaStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error({ err }, 'Payment provider call failed');
      throw new AppError(502, 'PAYMENTS_UNAVAILABLE', 'We couldn’t reach Stripe. Try again.');
    }
  }

  return {
    applyCheckout,

    /** Charges every invoice that is due. Returns how many were tried. */
    async run(): Promise<number> {
      if (!payments.enabled) return 0;
      const due = await db.invoice.findMany({
        where: { status: 'open', nextAttemptAt: { lte: now() } },
        select: { id: true },
        orderBy: { nextAttemptAt: 'asc' },
        take: BATCH,
      });
      for (const { id } of due) {
        await collect(id).catch((err: unknown) =>
          logger.warn({ err, invoiceId: id }, 'Could not charge an invoice; trying again later'),
        );
      }
      return due.length;
    },

    /** Applies what a webhook announced, after asking Stripe for the current facts. */
    async onNotice(body: Buffer, signature: string): Promise<void> {
      let notice: PaymentNotice | null;
      try {
        notice = payments.readWebhook(body, signature);
      } catch (err) {
        logger.warn({ err }, 'Webhook refused');
        throw new AppError(400, 'BAD_SIGNATURE', 'The signature does not match');
      }
      if (!notice) return;
      if (notice.kind === 'checkout') {
        await applyCheckout(await payments.checkout(notice.sessionId));
        return;
      }
      const result = await payments.chargeResult(notice.intentId);
      await settle(notice.paymentId, result);
    },

    async saveCardPage(organizationId: string): Promise<{ url: string }> {
      assertEnabled();
      return viaStripe(async () => {
        const customerId = await customerOf(organizationId);
        const { url } = await payments.saveCard({ customerId, returnUrl });
        return { url };
      });
    },

    async removeCard(organizationId: string): Promise<void> {
      const removed = await db.$transaction(async (tx) => {
        const s: Subscription = await lockSubscription(tx, organizationId, now());
        await tx.subscription.update({
          where: { organizationId },
          data: {
            paymentMethodId: null,
            cardBrand: null,
            cardLast4: null,
            cardExpMonth: null,
            cardExpYear: null,
            cardChangedAt: now(),
          },
        });
        return s.paymentMethodId;
      });
      if (removed && payments.enabled) await detach(removed);
    },

    /** Someone came back from Stripe's page; the webhook may not have arrived yet. */
    async confirm(organizationId: string, sessionId: string): Promise<void> {
      assertEnabled();
      await viaStripe(async () => {
        const checkout = await payments.checkout(sessionId);
        const s = await db.subscription.findUnique({ where: { organizationId } });
        if (!s?.stripeCustomerId || checkout.customerId !== s.stripeCustomerId) {
          throw new NotFoundError('Checkout not found');
        }
        await applyCheckout(checkout);
      });
    },

    /** A page to pay an open invoice by hand, with any card. */
    async payPage(organizationId: string, invoiceId: string): Promise<{ url: string }> {
      assertEnabled();
      const invoice = await db.invoice.findFirst({ where: { id: invoiceId, organizationId } });
      if (!invoice) throw new NotFoundError('Invoice not found');
      return viaStripe(async () => {
        if (invoice.checkoutSessionId) {
          const existing = await payments.checkout(invoice.checkoutSessionId);
          if (existing.state === 'open' && existing.url) return { url: existing.url };
          await applyCheckout(existing);
          if (existing.paid) throw new ConflictError('This invoice is already paid');
        }
        const page = await payments.payInvoice({
          customerId: await customerOf(organizationId),
          invoiceId,
          label: labelOf(invoice),
          amountMinor: invoice.totalMinor,
          currency: invoice.currency,
          returnUrl,
        });
        // Only now, with the invoice locked, is it sure nothing else is paying it.
        const problem = await db.$transaction(async (tx) => {
          const current = await lockInvoice(tx, invoiceId);
          if (current?.status !== 'open') return 'This invoice is already paid';
          const pending = await tx.payment.count({ where: { invoiceId, status: 'pending' } });
          if (pending > 0 || current.checkoutSessionId !== invoice.checkoutSessionId) {
            return 'A payment for this invoice is already under way. Try again in a few minutes.';
          }
          await tx.invoice.update({
            where: { id: invoiceId },
            data: { checkoutSessionId: page.id, checkoutAt: now() },
          });
          return null;
        });
        if (problem) {
          await payments.expireCheckout(page.id);
          throw new ConflictError(problem);
        }
        return { url: page.url };
      });
    },
  };
}
