import { cacheAside, cacheKey } from '@dishpatch/cache';
import { AppError, ForbiddenError, type Tenant, visibleBranchId } from '@dishpatch/common';
import {
  BASIC_REPORT_DAYS,
  BILLING_CURRENCY,
  reportDays,
  type EventEnvelope,
  type MerchantReport,
  type opsReportQuery,
  type OpsReport,
  type reportQuery,
} from '@dishpatch/contracts';
import { handleOnce } from '@dishpatch/messaging';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { inUnits, toCsv } from './csv.js';
import type { AnalyticsDeps } from './deps.js';
import { ANALYTICS_EVENTS, branchNeededFor, onEvent } from './on-event.js';
import {
  before,
  BY,
  courierSecondsByZone,
  currenciesOf,
  daysOf,
  deliveryTimesOf,
  hoursOf,
  NOTHING,
  sumBy,
  toMetrics,
  toOpsMetrics,
  totalsOf,
  type Slice,
} from './reports.js';
import { NO_ZONE, refreshRollups } from './rollups.js';

const CONSUMER = 'insights.analytics';
const CACHE_SECONDS = 60;
const TOP_RESTAURANTS = 20;

/** Facts about orders and shifts from events, and the reports made of them. */
export function createAnalytics(deps: AnalyticsDeps) {
  const { db, merchant, redis, logger, now = () => new Date() } = deps;

  let running: Promise<number> | null = null;
  let kicked: NodeJS.Timeout | null = null;

  /** Brings the rollups up to date. One pass at a time per instance. */
  function refresh(): Promise<number> {
    running ??= refreshRollups(db).finally(() => {
      running = null;
    });
    return running;
  }

  /** Refreshes soon: a burst of events makes one pass. */
  function kick() {
    kicked ??= setTimeout(() => {
      kicked = null;
      refresh().catch((err: unknown) => logger.warn({ err }, 'Rollup refresh failed'));
    }, 2_000);
    kicked.unref();
  }

  async function branchFor(event: EventEnvelope) {
    const branchId = branchNeededFor(event);
    if (!branchId) return null;
    try {
      return await merchant.branch(branchId);
    } catch (err) {
      // What we have will do; without it, the event is retried until merchant answers.
      if (await db.branchDimension.findUnique({ where: { id: branchId } })) return null;
      throw err;
    }
  }

  /** The branches a member may see, or a 403. Undefined: all of them. */
  function branchScope(tenant: Tenant, requested?: string): string | undefined {
    const isManager = tenant.organization.role === 'branch_manager';
    const own = visibleBranchId(tenant);
    if (isManager && !own) throw new ForbiddenError('You don’t manage a branch');
    if (own && requested && requested !== own) {
      throw new ForbiddenError('You only have access to your own branch');
    }
    return own ?? requested;
  }

  /** Basic plans see the last month; without an answer from merchant, everything. */
  async function analyticsFor(organizationId: string): Promise<'basic' | 'advanced'> {
    try {
      return (await merchant.entitlements(organizationId))?.analytics ?? 'basic';
    } catch (err) {
      logger.warn({ err, organizationId }, 'Plan lookup failed');
      return 'advanced';
    }
  }

  async function sliceFor(tenant: Tenant, query: z.output<typeof reportQuery>) {
    const branchId = branchScope(tenant, query.branchId);
    const organizationId = tenant.organization.id;
    const analytics = await analyticsFor(organizationId);
    // A day of slack: "today" may have started already where the reader is.
    const age = reportDays(query.from, now().toISOString().slice(0, 10));
    if (analytics === 'basic' && age > BASIC_REPORT_DAYS + 1) {
      throw new AppError(
        403,
        'PLAN_LIMIT',
        `Your plan’s reports go back ${BASIC_REPORT_DAYS} days. Upgrade to see up to a year.`,
      );
    }
    const slice: Slice = { from: query.from, to: query.to, organizationId, branchId };
    return { slice, analytics };
  }

  const seesFees = (tenant: Tenant) => tenant.organization.role !== 'branch_manager';

  async function build(
    slice: Slice,
    analytics: 'basic' | 'advanced',
    withFees: boolean,
  ): Promise<MerchantReport> {
    const { currency, otherCurrencies } = await currenciesOf(db, slice, BILLING_CURRENCY);
    const advanced = analytics === 'advanced';
    const [totals, previous, days, byBranch, byChannel, hours, deliveryTimes, branches] =
      await Promise.all([
        totalsOf(db, slice, currency),
        totalsOf(db, before(slice), currency),
        daysOf(db, slice, currency),
        sumBy(db, slice, currency, BY.branch),
        sumBy(db, slice, currency, BY.channel),
        advanced ? hoursOf(db, slice) : null,
        advanced ? deliveryTimesOf(db, slice) : null,
        db.branchDimension.findMany({
          where: {
            organizationId: slice.organizationId,
            ...(slice.branchId ? { id: slice.branchId } : {}),
          },
          orderBy: { name: 'asc' },
        }),
      ]);
    const sums = new Map(byBranch.map((row) => [row.key, row]));
    return {
      from: slice.from,
      to: slice.to,
      analytics,
      currency,
      otherCurrencies,
      totals: toMetrics(totals),
      previous: toMetrics(previous),
      fees: withFees
        ? {
            feesMinor: totals.fees,
            surchargesMinor: totals.surcharges,
            deliveries: totals.billed,
            currency: BILLING_CURRENCY,
          }
        : null,
      days,
      branches: branches.map(({ id, name }) => ({
        branchId: id,
        name,
        ...toMetrics(sums.get(id) ?? NOTHING),
      })),
      channels: byChannel.map(({ key, ...row }) => ({ channel: key, ...toMetrics(row) })),
      hours,
      deliveryTimes,
    };
  }

  async function buildOps(slice: Slice): Promise<OpsReport> {
    const { currency, otherCurrencies } = await currenciesOf(db, slice, BILLING_CURRENCY);
    const earlier = before(slice);
    const at = now();
    const [totals, previous, days, byZone, byOrganization, worked, workedBefore, zones] =
      await Promise.all([
        totalsOf(db, slice, currency),
        totalsOf(db, earlier, currency),
        daysOf(db, slice, currency),
        sumBy(db, slice, currency, BY.zone),
        sumBy(db, slice, currency, BY.organization),
        courierSecondsByZone(db, slice, at),
        courierSecondsByZone(db, earlier, at),
        db.zoneDimension.findMany({ orderBy: { name: 'asc' } }),
      ]);
    const all = (seconds: Map<string, number>) => [...seconds.values()].reduce((a, b) => a + b, 0);
    const sums = new Map(byZone.map((row) => [row.key, row]));
    const top = byOrganization.slice(0, TOP_RESTAURANTS);
    const names = new Map(
      (
        await db.branchDimension.findMany({
          where: { organizationId: { in: top.map((row) => row.key) } },
        })
      ).map((branch) => [branch.organizationId, branch.organizationName]),
    );
    const outside = sums.get(NO_ZONE);
    return {
      from: slice.from,
      to: slice.to,
      currency,
      otherCurrencies,
      totals: { ...toMetrics(totals), ...toOpsMetrics(totals, all(worked)) },
      previous: { ...toMetrics(previous), ...toOpsMetrics(previous, all(workedBefore)) },
      days,
      zones: [
        ...zones.map(({ id, name }) => {
          const row = sums.get(id) ?? NOTHING;
          return {
            zoneId: id,
            name,
            ...toMetrics(row),
            ...toOpsMetrics(row, worked.get(id) ?? 0),
          };
        }),
        // Pickups, and restaurants no zone covers.
        ...(outside
          ? [
              {
                zoneId: NO_ZONE,
                name: 'No zone',
                ...toMetrics(outside),
                ...toOpsMetrics(outside, 0),
              },
            ]
          : []),
      ],
      restaurants: top.map(({ key, ...row }) => ({
        organizationId: key,
        name: names.get(key) ?? 'Unknown',
        ...toMetrics(row),
      })),
    };
  }

  return {
    events: ANALYTICS_EVENTS,
    refresh,
    kick,

    /** Records an event, once. */
    async handle(event: EventEnvelope): Promise<void> {
      const branch = await branchFor(event);
      const { processed } = await handleOnce(db, CONSUMER, event.eventId, (tx) =>
        onEvent(tx, event, branch),
      );
      if (processed) kick();
    },

    async report(tenant: Tenant, query: z.output<typeof reportQuery>): Promise<MerchantReport> {
      const { slice, analytics } = await sliceFor(tenant, query);
      const fees = seesFees(tenant);
      const key = cacheKey(
        'insights',
        'report',
        slice.organizationId!,
        slice.branchId ?? 'all',
        slice.from,
        slice.to,
        analytics,
        fees ? 'fees' : 'no-fees',
      );
      return cacheAside(redis, key, CACHE_SECONDS, () => build(slice, analytics, fees));
    },

    /** A row per day, branch and currency: enough to check against orders and invoices. */
    async exportCsv(tenant: Tenant, query: z.output<typeof reportQuery>): Promise<string> {
      const { slice, analytics } = await sliceFor(tenant, query);
      if (analytics === 'basic') {
        throw new AppError(
          403,
          'PLAN_LIMIT',
          'Exports aren’t part of your plan. Upgrade to use them.',
        );
      }
      const [{ currency, otherCurrencies }, branches] = await Promise.all([
        currenciesOf(db, slice, BILLING_CURRENCY),
        db.branchDimension.findMany({ where: { organizationId: slice.organizationId } }),
      ]);
      const names = new Map(branches.map((branch) => [branch.id, branch.name]));
      const fees = seesFees(tenant);
      const key = Prisma.sql`date::text || '|' || branch_id::text || '|' || currency`;
      const rows = (
        await Promise.all(
          [currency, ...otherCurrencies].map(async (code) =>
            (await sumBy(db, slice, code, key)).filter((row) => row.key.endsWith(`|${code}`)),
          ),
        )
      ).flat();
      const percent = (rate: number | null) =>
        rate === null ? null : Number((rate * 100).toFixed(1));
      return toCsv(
        [
          'Date',
          'Branch',
          'Currency',
          'Orders',
          'Completed',
          'Rejected',
          'Cancelled',
          'Failed',
          'Revenue',
          'Average order',
          'Average prep minutes',
          'Ready on time %',
          'Average delivery minutes',
          'Courier deliveries',
          'Delivered on time %',
          'Average rating',
          'Ratings',
          ...(fees
            ? [`Delivery fees (${BILLING_CURRENCY})`, `Surcharges (${BILLING_CURRENCY})`]
            : []),
        ],
        rows
          .map((row) => {
            const [date, branchId, code] = row.key.split('|') as [string, string, string];
            return { row, date, code, branch: names.get(branchId) ?? branchId };
          })
          .sort((a, b) => a.date.localeCompare(b.date) || a.branch.localeCompare(b.branch))
          .map(({ row, date, branch, code }) => {
            const m = toMetrics(row);
            return [
              date,
              branch,
              code,
              m.orders,
              m.completed,
              m.rejected,
              m.cancelled,
              m.failed,
              inUnits(m.revenueMinor, code),
              m.averageOrderMinor === null ? null : inUnits(m.averageOrderMinor, code),
              m.prepMinutes,
              percent(m.prepOnTimeRate),
              m.deliveryMinutes,
              m.courierDeliveries,
              percent(m.onTimeRate),
              m.rating,
              m.ratings,
              ...(fees
                ? [inUnits(row.fees, BILLING_CURRENCY), inUnits(row.surcharges, BILLING_CURRENCY)]
                : []),
            ];
          }),
      );
    },

    opsReport(query: z.output<typeof opsReportQuery>): Promise<OpsReport> {
      const key = cacheKey('insights', 'ops-report', query.from, query.to);
      return cacheAside(redis, key, CACHE_SECONDS, () => buildOps(query));
    },
  };
}

export type Analytics = ReturnType<typeof createAnalytics>;
