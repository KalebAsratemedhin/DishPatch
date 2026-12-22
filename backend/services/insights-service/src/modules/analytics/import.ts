import type { InternalRequest, Logger } from '@dishpatch/common';
import type {
  AnalyticsDelivery,
  AnalyticsOrder,
  AnalyticsPage,
  AnalyticsShift,
  AnalyticsUsage,
  AnalyticsZone,
} from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import type { MerchantClient } from '../../infra/merchant.js';
import { changeOrder, placedAt, saveShiftWork, saveZone, withRating, withStatus } from './facts.js';
import { saveBranch } from './on-event.js';
import { refreshRollups } from './rollups.js';

type Request = <T>(path: string, init?: InternalRequest) => Promise<T>;

export interface ImportDeps {
  db: Db;
  merchant: MerchantClient;
  /** Internal clients of the services that own the history. */
  services: { orders: Request; merchant: Request; logistics: Request };
  logger: Logger;
}

/** Rows saved at once; the database pool has ten connections. */
const AT_ONCE = 8;

const date = (value: string | null) => (value === null ? null : new Date(value));

/**
 * Brings in everything from before analytics listened to events. Safe to repeat, and to run while
 * events arrive: what events already told is kept.
 */
export async function importHistory({ db, merchant, services, logger }: ImportDeps) {
  async function each<T>(
    request: Request,
    path: string,
    save: (row: T, fetchedAt: Date) => Promise<void>,
  ): Promise<number> {
    let count = 0;
    let after: string | null = null;
    do {
      const fetchedAt = new Date();
      const page: AnalyticsPage<T> = await request(
        `/internal/analytics/${path}?limit=500${after ? `&after=${after}` : ''}`,
      );
      const rows = page.rows.values();
      // Each worker takes the next row until there are none.
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (const row of rows) await save(row, fetchedAt);
        }),
      );
      count += page.rows.length;
      after = page.next;
      logger.info({ [path]: count }, 'Importing history');
    } while (after);
    return count;
  }

  // Kept as promises: workers asking at the same time share one answer.
  const zones = new Map<string, Promise<void>>();
  function zoneSaved(zone: AnalyticsZone): Promise<void> {
    let saved = zones.get(zone.id);
    if (!saved) zones.set(zone.id, (saved = db.$transaction((tx) => saveZone(tx, zone))));
    return saved;
  }

  const timezones = new Map<string, Promise<string>>();
  function timezoneOf(branchId: string): Promise<string> {
    let timezone = timezones.get(branchId);
    if (!timezone) {
      timezone = merchant.branch(branchId).then(async (branch) => {
        if (branch) await db.$transaction((tx) => saveBranch(tx, branch));
        return branch?.timezone ?? 'UTC';
      });
      timezones.set(branchId, timezone);
    }
    return timezone;
  }

  const orders = await each<AnalyticsOrder>(services.orders, 'orders', async (row, fetchedAt) => {
    const timezone = await timezoneOf(row.branchId);
    await db.$transaction((tx) =>
      changeOrder(tx, row, (fact) => ({
        ...(fact.createdAt ? {} : placedAt(new Date(row.createdAt), timezone)),
        channel: row.channel,
        fulfillment: row.fulfillment,
        currency: row.currency,
        totalMinor: row.totalMinor,
        ...withStatus(fact, row.status, fetchedAt),
        acceptedAt: fact.acceptedAt ?? date(row.acceptedAt),
        promisedReadyAt: fact.promisedReadyAt ?? date(row.promisedReadyAt),
        readyAt: fact.readyAt ?? date(row.readyAt),
        completedAt: fact.completedAt ?? date(row.completedAt),
        ...(row.rating && row.ratedAt ? withRating(fact, row.rating, new Date(row.ratedAt)) : {}),
      })),
    );
  });

  const deliveries = await each<AnalyticsDelivery>(
    services.logistics,
    'deliveries',
    async (row) => {
      if (row.zone) await zoneSaved(row.zone);
      await db.$transaction((tx) =>
        changeOrder(tx, row, (fact) => ({
          zoneId: row.zone?.id ?? null,
          courierId: fact.courierId ?? row.courierId,
          assignedAt: fact.assignedAt ?? date(row.assignedAt),
          courierEndedAt: fact.courierEndedAt ?? date(row.endedAt),
          courierDelivered: fact.courierDelivered || row.delivered,
          unassigned: fact.unassigned || row.unassigned,
        })),
      );
    },
  );

  const shifts = await each<AnalyticsShift>(services.logistics, 'shifts', async (row) => {
    await zoneSaved(row.zone);
    await db.$transaction((tx) =>
      saveShiftWork(tx, {
        shiftId: row.shiftId,
        courierId: row.courierId,
        zoneId: row.zone.id,
        startedAt: new Date(row.startedAt),
        ...(row.endedAt ? { endedAt: new Date(row.endedAt) } : {}),
      }),
    );
  });

  const usage = await each<AnalyticsUsage>(services.merchant, 'usage', (row) =>
    db.$transaction((tx) =>
      changeOrder(tx, row, () => ({
        feeMinor: row.feeMinor,
        surchargeMinor: row.surchargeMinor,
      })),
    ),
  );

  const days = await refreshRollups(db);
  return { orders, deliveries, shifts, usage, days };
}
