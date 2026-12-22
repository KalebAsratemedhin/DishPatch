import { DELIVERY_TIME_BOUNDS, ON_TIME_GRACE_MINUTES } from '@dishpatch/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';

/** Stands for "in no zone" in the rollups' key. */
export const NO_ZONE = '00000000-0000-0000-0000-000000000000';

const GRACE = Prisma.sql`make_interval(mins => ${ON_TIME_GRACE_MINUTES}::int)`;
const seconds = (from: string, to: string) =>
  Prisma.raw(`GREATEST(0, EXTRACT(EPOCH FROM ${to} - ${from}))`);

const TRIP = seconds('created_at', 'completed_at');
const DELIVERED = Prisma.sql`(fulfillment = 'delivery' AND status = 'delivered' AND completed_at IS NOT NULL)`;
const COMPLETED = Prisma.sql`(status = 'delivered' OR (fulfillment = 'pickup' AND status = 'picked_up'))`;
const PREPARED = Prisma.sql`(accepted_at IS NOT NULL AND ready_at IS NOT NULL)`;
const PROMISED = Prisma.sql`(courier_delivered AND courier_ended_at IS NOT NULL AND promised_dropoff_at IS NOT NULL)`;

/** How many deliveries took from one bound up to the next, as an array. */
const BUCKETS = Prisma.join(
  [0, ...DELIVERY_TIME_BOUNDS].map((from, i) => {
    const to = DELIVERY_TIME_BOUNDS[i];
    const below = to === undefined ? Prisma.empty : Prisma.sql` AND ${TRIP} < ${to * 60}::int`;
    return Prisma.sql`COUNT(*) FILTER (WHERE ${DELIVERED} AND ${TRIP} >= ${from * 60}::int${below})::int`;
  }),
);

const DAYS_PER_PASS = 50;

/**
 * Rebuilds the rollups of branch-days that changed. Several instances may do this at once: each
 * takes days nobody else has. Returns how many days it did.
 */
export async function refreshRollups(db: Db): Promise<number> {
  let total = 0;
  for (;;) {
    const count = await db.$transaction(
      async (tx) => {
        const days = await tx.$queryRaw<{ branch_id: string; day: string }[]>`
          DELETE FROM "analytics"."dirty_days" WHERE (branch_id, date) IN (
            SELECT branch_id, date FROM "analytics"."dirty_days"
            ORDER BY date DESC, branch_id LIMIT ${DAYS_PER_PASS}::int FOR UPDATE SKIP LOCKED
          ) RETURNING branch_id, date::text AS day`;
        if (days.length === 0) return 0;
        const changed = Prisma.join(
          days.map((d) => Prisma.sql`(${d.branch_id}::uuid, ${d.day}::date)`),
        );
        await tx.$executeRaw`
          DELETE FROM "analytics"."hourly_rollups" WHERE (branch_id, date) IN (${changed})`;
        await tx.$executeRaw`
          INSERT INTO "analytics"."hourly_rollups" (
            branch_id, date, hour, channel, currency, zone_id, organization_id,
            orders, completed, rejected, cancelled, failed, revenue_minor,
            prep_count, prep_seconds, prep_on_time,
            delivery_count, delivery_seconds, delivery_times,
            courier_deliveries, promised, on_time, dispatched, unassigned, busy_seconds,
            billed, fee_minor, surcharge_minor, ratings, rating_sum
          )
          SELECT
            branch_id, local_date, local_hour, channel, currency,
            COALESCE(zone_id, ${NO_ZONE}::uuid), organization_id,
            COUNT(*),
            COUNT(*) FILTER (WHERE ${COMPLETED}),
            COUNT(*) FILTER (WHERE status = 'rejected'),
            COUNT(*) FILTER (WHERE status = 'cancelled'),
            COUNT(*) FILTER (WHERE status = 'failed'),
            COALESCE(SUM(total_minor) FILTER (WHERE ${COMPLETED}), 0),
            COUNT(*) FILTER (WHERE ${PREPARED}),
            COALESCE(SUM(${seconds('accepted_at', 'ready_at')}) FILTER (WHERE ${PREPARED}), 0),
            COUNT(*) FILTER (WHERE ${PREPARED} AND ready_at <= promised_ready_at + ${GRACE}),
            COUNT(*) FILTER (WHERE ${DELIVERED}),
            COALESCE(SUM(${TRIP}) FILTER (WHERE ${DELIVERED}), 0),
            ARRAY[${BUCKETS}],
            COUNT(*) FILTER (WHERE courier_delivered),
            COUNT(*) FILTER (WHERE ${PROMISED}),
            COUNT(*) FILTER (WHERE ${PROMISED} AND courier_ended_at <= promised_dropoff_at + ${GRACE}),
            COUNT(*) FILTER (WHERE assigned_at IS NOT NULL OR unassigned),
            COUNT(*) FILTER (WHERE unassigned),
            COALESCE(SUM(${seconds('assigned_at', 'courier_ended_at')}), 0),
            COUNT(fee_minor),
            COALESCE(SUM(fee_minor), 0),
            COALESCE(SUM(surcharge_minor), 0),
            COUNT(rating),
            COALESCE(SUM(rating), 0)
          FROM "analytics"."orders"
          WHERE created_at IS NOT NULL AND (branch_id, local_date) IN (${changed})
          GROUP BY 1, 2, 3, 4, 5, 6, 7`;
        return days.length;
      },
      { timeout: 60_000 },
    );
    total += count;
    if (count < DAYS_PER_PASS) return total;
  }
}
