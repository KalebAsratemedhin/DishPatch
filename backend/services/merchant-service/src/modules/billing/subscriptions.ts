import { AppError } from '@dishpatch/common';
import {
  createEvent,
  entitlementsOf,
  PLANS,
  subscriptionChanged,
  subscriptionCreated,
  type PlanId,
  type SubscriptionStatus,
} from '@dishpatch/contracts';
import type { Prisma, Subscription } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { monthOf, planName } from './pricing.js';

export type Tx = Prisma.TransactionClient;

const FIRST_PLAN: PlanId = 'starter';

export const billingMeta = (organizationId: string) => ({
  producer: SERVICE,
  tenantId: organizationId,
});

/** The plan's terms as of now, kept so a later price change never rewrites the past. */
const termsOf = (id: PlanId) => {
  // Plans once covered some deliveries and priced the rest; customers pay for them now.
  return { plan: id, priceMinor: PLANS[id].priceMinor, includedDeliveries: 0, deliveryFeeMinor: 0 };
};

/** Puts an organization on the first plan, unless it already has one. */
export async function startSubscription(tx: Tx, organizationId: string, at: Date): Promise<void> {
  const { start, end } = monthOf(at);
  const { count } = await tx.subscription.createMany({
    data: {
      organizationId,
      plan: FIRST_PLAN,
      periodStart: start,
      periodEnd: end,
      createdAt: at,
    },
    skipDuplicates: true,
  });
  if (count === 0) return;
  await tx.planPeriod.create({
    data: { organizationId, ...termsOf(FIRST_PLAN), startsAt: at },
  });
  await addToOutbox(tx, [
    createEvent(
      subscriptionCreated,
      { organizationId, plan: FIRST_PLAN },
      billingMeta(organizationId),
    ),
  ]);
}

/** The organization's subscription, locked until the transaction ends. */
export async function lockSubscription(
  tx: Tx,
  organizationId: string,
  at: Date,
): Promise<Subscription> {
  await startSubscription(tx, organizationId, at);
  await tx.$executeRaw`
    SELECT 1 FROM "billing"."subscriptions"
    WHERE organization_id = ${organizationId}::uuid FOR UPDATE`;
  return tx.subscription.findUniqueOrThrow({ where: { organizationId } });
}

/** Saves a change of plan or status with its event. */
async function change(
  tx: Tx,
  subscription: Subscription,
  to: { plan?: PlanId; status?: SubscriptionStatus },
): Promise<Subscription> {
  const updated = await tx.subscription.update({
    where: { organizationId: subscription.organizationId },
    data: { ...to, ...(to.plan ? { pendingPlan: null } : {}) },
  });
  await addToOutbox(tx, [
    createEvent(
      subscriptionChanged,
      {
        organizationId: subscription.organizationId,
        previousPlan: subscription.plan as PlanId,
        plan: updated.plan as PlanId,
        previousStatus: subscription.status,
        status: updated.status,
      },
      billingMeta(subscription.organizationId),
    ),
  ]);
  return updated;
}

/** Moves to another plan from `at` on. */
export async function switchPlan(tx: Tx, subscription: Subscription, plan: PlanId, at: Date) {
  const { organizationId } = subscription;
  await tx.planPeriod.updateMany({
    where: { organizationId, endsAt: null },
    data: { endsAt: at },
  });
  await tx.planPeriod.create({ data: { organizationId, ...termsOf(plan), startsAt: at } });
  return change(tx, subscription, { plan });
}

export const setStatus = (tx: Tx, subscription: Subscription, status: SubscriptionStatus) =>
  subscription.status === status ? subscription : change(tx, subscription, { status });

export type LimitedThing = 'branches' | 'menuItems';

export class PlanLimitError extends AppError {
  constructor(message: string) {
    super(403, 'PLAN_LIMIT', message);
  }
}

/**
 * Refuses one more branch or menu item than the plan allows. `count` runs with the subscription
 * locked, so two requests at once can't both take the last place.
 */
export async function assertRoomFor(
  tx: Tx,
  organizationId: string,
  thing: LimitedThing,
  count: () => Promise<number>,
  at: Date,
): Promise<void> {
  const subscription = await lockSubscription(tx, organizationId, at);
  const { branchLimit, menuItemLimit } = entitlementsOf(
    subscription.plan as PlanId,
    subscription.status,
  );
  const limit = thing === 'branches' ? branchLimit : menuItemLimit;
  if (limit === null || (await count()) < limit) return;
  const things = thing === 'branches' ? 'branches' : 'menu items';
  throw new PlanLimitError(
    subscription.status === 'unpaid'
      ? `Pay your open invoices to add more ${things}`
      : `The ${planName(subscription.plan)} plan covers ${limit} ${things}. Upgrade under Billing to add more.`,
  );
}
