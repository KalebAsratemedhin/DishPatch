import { AppError, NotFoundError, type Tenant } from '@dishpatch/common';
import {
  BILLING_CURRENCY,
  createEvent,
  entitlementsOf,
  isUpgrade,
  PLANS,
  usageRecorded,
  type AnalyticsPage,
  type analyticsPageQuery,
  type AnalyticsUsage,
  type BillingOverview,
  type deliveryCompleted,
  type Entitlements,
  type InvoiceDetail,
  type InvoiceSummary,
  type PlanId,
  type SubscriptionStatus,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import { addToOutbox } from '../../infra/events.js';
import { createAccounts } from './accounts.js';
import { createCollection } from './collection.js';
import type { BillingDeps } from './deps.js';
import { createInvoicing, currentCharges } from './invoicing.js';
import { toCard, toInvoiceDetail, toInvoiceSummary } from './mappers.js';
import { renderInvoicePdf } from './pdf.js';
import {
  assertRoomFor,
  billingMeta,
  lockSubscription,
  PlanLimitError,
  startSubscription,
  switchPlan,
  type LimitedThing,
  type Tx,
} from './subscriptions.js';

/** Plans, the usage ledger, monthly invoices and their payment. */
export function createBilling(options: BillingDeps) {
  const deps = { ...options, now: options.now ?? (() => new Date()) };
  const { db, events, logger, payments, organizations, entitlementsCache, now } = deps;
  const invoicing = createInvoicing(deps);
  const collection = createCollection(deps);
  const accounts = createAccounts(deps);

  let running: Promise<void> | null = null;

  /** Invoices months that ended, then charges what is due. One pass at a time per instance. */
  function tick(): Promise<void> {
    running ??= (async () => {
      const invoiced = await invoicing.run();
      if (invoiced > 0) logger.info({ invoiced }, 'Billing periods closed');
      await collection.run();
    })().finally(() => {
      running = null;
    });
    return running;
  }

  /** Runs a pass soon, without waiting for it. */
  const kick = () =>
    void tick().catch((err: unknown) => logger.warn({ err }, 'Billing pass failed'));

  async function overview(organizationId: string): Promise<BillingOverview> {
    return db.$transaction(async (tx) => {
      const s = await lockSubscription(tx, organizationId, now());
      const { usage, lines, totalMinor } = await currentCharges(tx, s);
      const overdue = await tx.invoice.aggregate({
        where: { organizationId, status: 'open', failures: { gt: 0 } },
        _sum: { totalMinor: true },
      });
      return {
        plan: s.plan as PlanId,
        pendingPlan: s.pendingPlan as PlanId | null,
        status: s.status,
        periodStart: s.periodStart.toISOString(),
        periodEnd: s.periodEnd.toISOString(),
        deliveries: usage.length,
        estimate: { lines, totalMinor },
        currency: BILLING_CURRENCY,
        card: toCard(s),
        paymentsEnabled: payments.enabled,
        overdueMinor: overdue._sum.totalMinor ?? 0,
      };
    });
  }

  async function loadInvoice(organizationId: string, id: string) {
    const invoice = await db.invoice.findFirst({
      where: { id, organizationId },
      include: {
        lines: { orderBy: { position: 'asc' } },
        usage: { orderBy: { completedAt: 'asc' } },
        payments: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!invoice) throw new NotFoundError('Invoice not found');
    return toInvoiceDetail(invoice);
  }

  return {
    tick,
    kick,

    // ---- For the other modules -----------------------------------------------------------------

    /** With a new organization, in its transaction. */
    start: (tx: Tx, organizationId: string) => startSubscription(tx, organizationId, now()),

    /** Refuses one more than the plan allows (in the transaction that adds it). */
    assertRoomFor: (
      tx: Tx,
      organizationId: string,
      thing: LimitedThing,
      count: () => Promise<number>,
    ) => assertRoomFor(tx, organizationId, thing, count, now()),

    /** Plans and payment status by organization (the ones without a row yet are left out). */
    async plans(): Promise<Map<string, { plan: PlanId; status: SubscriptionStatus }>> {
      const rows = await db.subscription.findMany({
        select: { organizationId: true, plan: true, status: true },
      });
      return new Map(
        rows.map((s) => [s.organizationId, { plan: s.plan as PlanId, status: s.status }]),
      );
    },

    // ---- For other services --------------------------------------------------------------------

    async entitlements(organizationId: string): Promise<Entitlements> {
      const s = await db.subscription.findUnique({ where: { organizationId } });
      if (!s) throw new NotFoundError('No such organization');
      return entitlementsOf(s.plan as PlanId, s.status);
    },

    async usagePage({
      after,
      limit,
    }: z.output<typeof analyticsPageQuery>): Promise<AnalyticsPage<AnalyticsUsage>> {
      const rows = await db.usageRecord.findMany({
        where: after ? { deliveryId: { gt: after } } : {},
        orderBy: { deliveryId: 'asc' },
        take: limit,
      });
      return {
        next: rows.length === limit ? rows.at(-1)!.deliveryId : null,
        rows: rows.map((u) => ({
          orderId: u.orderId,
          organizationId: u.organizationId,
          branchId: u.branchId,
          feeMinor: u.feeMinor,
          surchargeMinor: u.distanceSurchargeMinor + u.zoneSurchargeMinor,
        })),
      };
    },

    /** A courier completed a delivery: into the ledger. Its customer pays for it, not the plan. */
    async recordUsage(tx: Tx, p: z.output<typeof deliveryCompleted.payload>): Promise<void> {
      if (!(await organizations.contact(p.organizationId))) {
        logger.warn({ deliveryId: p.deliveryId }, 'Delivery of an unknown organization not billed');
        return;
      }
      await startSubscription(tx, p.organizationId, now());
      const completedAt = new Date(p.at);
      const terms =
        (await tx.planPeriod.findFirst({
          where: { organizationId: p.organizationId, startsAt: { lte: completedAt } },
          orderBy: { startsAt: 'desc' },
        })) ??
        (await tx.planPeriod.findFirstOrThrow({
          where: { organizationId: p.organizationId },
          orderBy: { startsAt: 'asc' },
        }));
      const { count } = await tx.usageRecord.createMany({
        data: {
          deliveryId: p.deliveryId,
          organizationId: p.organizationId,
          branchId: p.branchId,
          orderId: p.orderId,
          completedAt,
          distanceKm: p.distanceKm,
          plan: terms.plan,
          feeMinor: 0,
          extraKm: 0,
          distanceSurchargeMinor: 0,
          zoneName: p.zoneName ?? null,
          zoneSurchargeMinor: 0,
        },
        skipDuplicates: true,
      });
      if (count === 0) return;
      await addToOutbox(tx, [
        createEvent(
          usageRecorded,
          {
            organizationId: p.organizationId,
            branchId: p.branchId,
            deliveryId: p.deliveryId,
            orderId: p.orderId,
            completedAt: completedAt.toISOString(),
            feeMinor: 0,
            surchargeMinor: 0,
            currency: BILLING_CURRENCY,
          },
          billingMeta(p.organizationId),
        ),
      ]);
    },

    /** Where customers' online payments to an organization go; null: it can't take them. */
    paymentAccountOf: accounts.accountOf,

    onWebhook: (body: Buffer, signature: string) => collection.onNotice(body, signature),

    // ---- For owners ----------------------------------------------------------------------------

    overview: (tenant: Tenant) => overview(tenant.organization.id),

    /**
     * Upgrades apply at once (the month is shared between the plans by time); downgrades when the
     * period ends. Choosing the current plan calls off a waiting downgrade.
     */
    async changePlan(tenant: Tenant, plan: PlanId): Promise<BillingOverview> {
      const organizationId = tenant.organization.id;
      const [branches, items] = await Promise.all([
        organizations.branchCount(organizationId),
        organizations.menuItemCount(organizationId),
      ]);
      await db.$transaction(async (tx) => {
        const at = now();
        // The last month may be waiting for its invoice: that one is on the old plan.
        const s = await invoicing.closeEnded(
          tx,
          await lockSubscription(tx, organizationId, at),
          at,
        );
        if (isUpgrade(s.plan as PlanId, plan)) {
          if (s.status === 'unpaid') {
            throw new AppError(409, 'INVOICES_UNPAID', 'Pay your open invoices before upgrading');
          }
          if (payments.enabled && !s.paymentMethodId) {
            throw new AppError(409, 'CARD_REQUIRED', 'Add a card first to upgrade');
          }
          await switchPlan(tx, s, plan, at);
          return;
        }
        if (plan !== s.plan) {
          const { name, branchLimit, menuItemLimit } = PLANS[plan];
          if (branchLimit !== null && branches > branchLimit) {
            throw new PlanLimitError(
              `${name} covers ${branchLimit} branches and you have ${branches}`,
            );
          }
          if (menuItemLimit !== null && items > menuItemLimit) {
            throw new PlanLimitError(
              `${name} covers ${menuItemLimit} menu items and you have ${items}`,
            );
          }
        }
        await tx.subscription.update({
          where: { organizationId },
          data: { pendingPlan: plan === s.plan ? null : plan },
        });
      });
      events.notify();
      await entitlementsCache.forget(organizationId);
      return overview(organizationId);
    },

    account: (tenant: Tenant) => accounts.status(tenant.organization.id),
    connectAccount: (tenant: Tenant) => accounts.connectPage(tenant.organization.id),

    saveCardPage: (tenant: Tenant) => collection.saveCardPage(tenant.organization.id),

    async removeCard(tenant: Tenant): Promise<BillingOverview> {
      await collection.removeCard(tenant.organization.id);
      return overview(tenant.organization.id);
    },

    async confirmCheckout(tenant: Tenant, sessionId: string): Promise<BillingOverview> {
      await collection.confirm(tenant.organization.id, sessionId);
      kick();
      return overview(tenant.organization.id);
    },

    async invoices(tenant: Tenant): Promise<InvoiceSummary[]> {
      const rows = await db.invoice.findMany({
        where: { organizationId: tenant.organization.id },
        orderBy: { periodStart: 'desc' },
        take: 60,
      });
      return rows.map(toInvoiceSummary);
    },

    invoice: (tenant: Tenant, id: string): Promise<InvoiceDetail> =>
      loadInvoice(tenant.organization.id, id),

    async invoicePdf(tenant: Tenant, id: string): Promise<{ filename: string; pdf: Buffer }> {
      const invoice = await loadInvoice(tenant.organization.id, id);
      return { filename: `${invoice.number}.pdf`, pdf: await renderInvoicePdf(invoice) };
    },

    payPage: (tenant: Tenant, id: string) => collection.payPage(tenant.organization.id, id),
  };
}

export type Billing = ReturnType<typeof createBilling>;
