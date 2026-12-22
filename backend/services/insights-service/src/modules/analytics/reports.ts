import {
  DELIVERY_TIME_BOUNDS,
  reportDays,
  type OpsMetrics,
  type ReportDay,
  type ReportMetrics,
} from '@dishpatch/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';

const DAY = 86_400_000;
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

export interface Slice {
  from: string;
  to: string;
  organizationId?: string;
  branchId?: string;
}

/** The same number of days just before. */
export const before = (slice: Slice): Slice => {
  const days = reportDays(slice.from, slice.to);
  return { ...slice, from: addDays(slice.from, -days), to: addDays(slice.from, -1) };
};

const where = ({ from, to, organizationId, branchId }: Slice) => Prisma.sql`
  date BETWEEN ${from}::date AND ${to}::date
  ${organizationId ? Prisma.sql`AND organization_id = ${organizationId}::uuid` : Prisma.empty}
  ${branchId ? Prisma.sql`AND branch_id = ${branchId}::uuid` : Prisma.empty}`;

/** What rows of the rollups add up to. Everything here can be summed again. */
export interface Sums {
  orders: number;
  completed: number;
  rejected: number;
  cancelled: number;
  failed: number;
  revenue: number;
  /** Completed orders in the report's currency (what the average divides by). */
  paid: number;
  prepCount: number;
  prepSeconds: number;
  prepOnTime: number;
  deliveryCount: number;
  deliverySeconds: number;
  courierDeliveries: number;
  promised: number;
  onTime: number;
  dispatched: number;
  unassigned: number;
  busySeconds: number;
  billed: number;
  fees: number;
  surcharges: number;
  ratings: number;
  ratingSum: number;
}

/** Totals per `key` (an expression over the rollups) of a slice. Amounts in `currency` only. */
export function sumBy(db: Db, slice: Slice, currency: string, key: Prisma.Sql) {
  const sum = (column: string) => Prisma.raw(`COALESCE(SUM(${column}), 0)::float8`);
  return db.$queryRaw<(Sums & { key: string })[]>`
    SELECT ${key} AS key,
      ${sum('orders')} AS orders,
      ${sum('completed')} AS completed,
      ${sum('rejected')} AS rejected,
      ${sum('cancelled')} AS cancelled,
      ${sum('failed')} AS failed,
      COALESCE(SUM(revenue_minor) FILTER (WHERE currency = ${currency}), 0)::float8 AS revenue,
      COALESCE(SUM(completed) FILTER (WHERE currency = ${currency}), 0)::float8 AS paid,
      ${sum('prep_count')} AS "prepCount",
      ${sum('prep_seconds')} AS "prepSeconds",
      ${sum('prep_on_time')} AS "prepOnTime",
      ${sum('delivery_count')} AS "deliveryCount",
      ${sum('delivery_seconds')} AS "deliverySeconds",
      ${sum('courier_deliveries')} AS "courierDeliveries",
      ${sum('promised')} AS promised,
      ${sum('on_time')} AS "onTime",
      ${sum('dispatched')} AS dispatched,
      ${sum('unassigned')} AS unassigned,
      ${sum('busy_seconds')} AS "busySeconds",
      ${sum('billed')} AS billed,
      ${sum('fee_minor')} AS fees,
      ${sum('surcharge_minor')} AS surcharges,
      ${sum('ratings')} AS ratings,
      ${sum('rating_sum')} AS "ratingSum"
    FROM "analytics"."hourly_rollups"
    WHERE ${where(slice)}
    GROUP BY 1
    ORDER BY orders DESC, key`;
}

export const BY = {
  day: Prisma.sql`date::text`,
  branch: Prisma.sql`branch_id::text`,
  organization: Prisma.sql`organization_id::text`,
  channel: Prisma.sql`channel`,
  zone: Prisma.sql`zone_id::text`,
  all: Prisma.sql`'all'::text`,
};

export const NOTHING: Sums = {
  orders: 0,
  completed: 0,
  rejected: 0,
  cancelled: 0,
  failed: 0,
  revenue: 0,
  paid: 0,
  prepCount: 0,
  prepSeconds: 0,
  prepOnTime: 0,
  deliveryCount: 0,
  deliverySeconds: 0,
  courierDeliveries: 0,
  promised: 0,
  onTime: 0,
  dispatched: 0,
  unassigned: 0,
  busySeconds: 0,
  billed: 0,
  fees: 0,
  surcharges: 0,
  ratings: 0,
  ratingSum: 0,
};

export async function totalsOf(db: Db, slice: Slice, currency: string): Promise<Sums> {
  return (await sumBy(db, slice, currency, BY.all))[0] ?? NOTHING;
}

const divide = (a: number, b: number) => (b === 0 ? null : a / b);
const rounded = (value: number | null, digits: number) =>
  value === null ? null : Number(value.toFixed(digits));

export function toMetrics(s: Sums): ReportMetrics {
  return {
    orders: s.orders,
    completed: s.completed,
    rejected: s.rejected,
    cancelled: s.cancelled,
    failed: s.failed,
    revenueMinor: s.revenue,
    averageOrderMinor: rounded(divide(s.revenue, s.paid), 0),
    prepMinutes: rounded(divide(s.prepSeconds / 60, s.prepCount), 1),
    prepOnTimeRate: rounded(divide(s.prepOnTime, s.prepCount), 4),
    deliveryMinutes: rounded(divide(s.deliverySeconds / 60, s.deliveryCount), 1),
    courierDeliveries: s.courierDeliveries,
    onTimeRate: rounded(divide(s.onTime, s.promised), 4),
    rating: rounded(divide(s.ratingSum, s.ratings), 2),
    ratings: s.ratings,
  };
}

export function toOpsMetrics(s: Sums, courierSeconds: number): OpsMetrics {
  const utilization = divide(s.busySeconds, courierSeconds);
  return {
    dispatched: s.dispatched,
    unassigned: s.unassigned,
    courierHours: Number((courierSeconds / 3600).toFixed(1)),
    busyHours: Number((s.busySeconds / 3600).toFixed(1)),
    // Finishing a delivery after clocking out can take it past the time clocked in.
    utilization: utilization === null ? null : rounded(Math.min(1, utilization), 4),
  };
}

/** The currency most of the slice's orders are in, and any others. */
export async function currenciesOf(db: Db, slice: Slice, fallback: string) {
  const rows = await db.$queryRaw<{ currency: string }[]>`
    SELECT currency FROM "analytics"."hourly_rollups" WHERE ${where(slice)}
    GROUP BY currency ORDER BY SUM(orders) DESC, currency`;
  const [currency = fallback, ...others] = rows.map((row) => row.currency);
  return { currency, otherCurrencies: others.sort() };
}

/** Every day of the slice, the ones without orders included. */
export async function daysOf(db: Db, slice: Slice, currency: string): Promise<ReportDay[]> {
  const rows = new Map((await sumBy(db, slice, currency, BY.day)).map((row) => [row.key, row]));
  return Array.from({ length: reportDays(slice.from, slice.to) }, (_, i) => {
    const date = addDays(slice.from, i);
    return { date, ...toMetrics(rows.get(date) ?? NOTHING) };
  });
}

export const hoursOf = (db: Db, slice: Slice) => db.$queryRaw<
  { weekday: number; hour: number; orders: number }[]
>`
  SELECT EXTRACT(ISODOW FROM date)::int AS weekday, hour, SUM(orders)::int AS orders
  FROM "analytics"."hourly_rollups" WHERE ${where(slice)}
  GROUP BY 1, 2 ORDER BY 1, 2`;

export async function deliveryTimesOf(db: Db, slice: Slice): Promise<number[]> {
  const rows = await db.$queryRaw<{ bucket: number; deliveries: number }[]>`
    SELECT t.bucket::int AS bucket, SUM(t.deliveries)::int AS deliveries
    FROM "analytics"."hourly_rollups",
      UNNEST(delivery_times) WITH ORDINALITY AS t(deliveries, bucket)
    WHERE ${where(slice)} GROUP BY 1`;
  const counts = new Map(rows.map((row) => [row.bucket, row.deliveries]));
  return Array.from({ length: DELIVERY_TIME_BOUNDS.length + 1 }, (_, i) => counts.get(i + 1) ?? 0);
}

/** A shift nobody closed stops counting after this. */
const LONGEST_SHIFT_HOURS = 16;

/** Seconds couriers were clocked in, by zone. Shifts still going count up to now. */
export async function courierSecondsByZone(db: Db, { from, to }: Slice, now: Date) {
  const rows = await db.$queryRaw<{ zone: string; seconds: number }[]>`
    SELECT zone_id::text AS zone, SUM(GREATEST(0, EXTRACT(EPOCH FROM LEAST(
      COALESCE(ended_at, ${now}::timestamptz),
      started_at + make_interval(hours => ${LONGEST_SHIFT_HOURS}::int)
    ) - started_at)))::float8 AS seconds
    FROM "analytics"."shift_work"
    WHERE started_at IS NOT NULL AND local_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1`;
  return new Map(rows.map((row) => [row.zone, row.seconds]));
}
