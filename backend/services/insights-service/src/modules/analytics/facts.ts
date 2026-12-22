import type { Prisma } from '../../generated/prisma/client.js';
import type { OrderFact } from '../../generated/prisma/client.js';
import { localTime } from './local-time.js';

export type Tx = Prisma.TransactionClient;
export type FactPatch = Partial<Omit<OrderFact, 'orderId' | 'organizationId' | 'branchId'>>;

export interface OrderRef {
  orderId: string;
  organizationId: string;
  branchId: string;
}

/**
 * Changes what is known about one order, creating it when this is the first we hear of it, and
 * marks its day for the rollups. The row is locked, so `patch` can compare with what is there.
 */
export async function changeOrder(
  tx: Tx,
  { orderId, organizationId, branchId }: OrderRef,
  patch: (fact: OrderFact) => FactPatch,
): Promise<void> {
  await tx.orderFact.createMany({
    data: { orderId, organizationId, branchId },
    skipDuplicates: true,
  });
  await tx.$queryRaw`
    SELECT 1 FROM "analytics"."orders" WHERE order_id = ${orderId}::uuid FOR UPDATE`;
  const before = await tx.orderFact.findUniqueOrThrow({ where: { orderId } });
  const fact = await tx.orderFact.update({ where: { orderId }, data: patch(before) });
  if (!fact.localDate) return;
  // An update, not "do nothing": it waits for a refresh of this day under way, which may have
  // missed this change, and then marks the day again.
  await tx.$executeRaw`
    INSERT INTO "analytics"."dirty_days" (branch_id, date)
    VALUES (${fact.branchId}::uuid, ${fact.localDate}::date)
    ON CONFLICT (branch_id, date) DO UPDATE SET date = EXCLUDED.date`;
}

/** The order's status as of `at`, unless something later is known already. */
export const withStatus = (fact: OrderFact, status: string, at: Date): FactPatch =>
  fact.statusAt && fact.statusAt > at ? {} : { status, statusAt: at };

/** A rating given at `at`, unless a later one is known. */
export const withRating = (fact: OrderFact, rating: number, at: Date): FactPatch =>
  fact.ratedAt && fact.ratedAt > at ? {} : { rating, ratedAt: at };

export const placedAt = (at: Date, timezone: string): FactPatch => {
  const { date, hour } = localTime(at, timezone);
  return { createdAt: at, localDate: date, localHour: hour };
};

export interface Zone {
  id: string;
  name: string;
  timezone: string;
}

export async function saveZone(tx: Tx, { id, name, timezone }: Zone): Promise<void> {
  await tx.zoneDimension.upsert({
    where: { id },
    create: { id, name, timezone },
    update: { name, timezone },
  });
}

/** Adds what is known of a courier's time on a shift; the start or the end may come first. */
export async function saveShiftWork(
  tx: Tx,
  work: { shiftId: string; courierId: string; zoneId: string; startedAt?: Date; endedAt?: Date },
): Promise<void> {
  const { shiftId, courierId, zoneId, startedAt, endedAt } = work;
  const zone = await tx.zoneDimension.findUnique({ where: { id: zoneId } });
  const known = {
    ...(startedAt
      ? { startedAt, localDate: localTime(startedAt, zone?.timezone ?? 'UTC').date }
      : {}),
    ...(endedAt ? { endedAt } : {}),
  };
  await tx.shiftWork.createMany({ data: { shiftId, courierId, zoneId }, skipDuplicates: true });
  await tx.shiftWork.update({
    where: { shiftId_courierId: { shiftId, courierId } },
    data: known,
  });
}
