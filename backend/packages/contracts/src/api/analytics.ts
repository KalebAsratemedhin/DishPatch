import { z } from 'zod';
import type { Fulfillment, OrderStatus } from './orders.js';

/**
 * Reports (insights-service → analytics). Days and hours are the branch's own local time, and an
 * order counts on the day it was placed, whatever happens to it later.
 */

/** The longest range one report covers. */
export const MAX_REPORT_DAYS = 366;
/** How far back reports go on plans with basic analytics. */
export const BASIC_REPORT_DAYS = 31;
/** Food or deliveries later than promised by no more than this still count as on time. */
export const ON_TIME_GRACE_MINUTES = 5;

const DAY = 86_400_000;
/** Days from `from` to `to`, both included. */
export const reportDays = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;

const range = { from: z.iso.date(), to: z.iso.date() };
const checkRange = (q: { from: string; to: string }, ctx: z.RefinementCtx) => {
  const days = reportDays(q.from, q.to);
  if (days < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Ends before it starts' });
  if (days > MAX_REPORT_DAYS) {
    ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose a year at most' });
  }
};
export const reportQuery = z
  .object({ ...range, branchId: z.uuid().optional() })
  .superRefine(checkRange);
export type ReportQuery = z.input<typeof reportQuery>;
export const opsReportQuery = z.object(range).superRefine(checkRange);
export type OpsReportQuery = z.input<typeof opsReportQuery>;

/** The figures every slice of a report has. Averages and rates are null without data for them. */
export interface ReportMetrics {
  /** Orders placed. */
  orders: number;
  /** Delivered, or collected by the customer. */
  completed: number;
  rejected: number;
  cancelled: number;
  /** Went out but couldn't be delivered. */
  failed: number;
  /** What completed orders came to, in the report's currency. */
  revenueMinor: number;
  averageOrderMinor: number | null;
  /** Accepted → ready. */
  prepMinutes: number | null;
  /** 0–1: ready when promised on accepting. */
  prepOnTimeRate: number | null;
  /** Placed → delivered, for delivery orders. */
  deliveryMinutes: number | null;
  /** Deliveries completed by Dishpatch couriers. */
  courierDeliveries: number;
  /** 0–1: delivered by the time given when the courier took the order. */
  onTimeRate: number | null;
  rating: number | null;
  ratings: number;
}

export interface DeliveryFees {
  /** In billing's currency. Per-delivery fees at the plan's price, before included deliveries. */
  feesMinor: number;
  surchargesMinor: number;
  deliveries: number;
  currency: string;
}

export interface ReportDay extends ReportMetrics {
  /** YYYY-MM-DD */
  date: string;
}

/** Upper bounds in minutes of all but the last (open-ended) delivery time bucket. */
export const DELIVERY_TIME_BOUNDS = [20, 30, 40, 50, 60] as const;

export interface MerchantReport {
  from: string;
  to: string;
  /** Basic plans: no peak hours, delivery time spread or export, and 31 days back. */
  analytics: 'basic' | 'advanced';
  /** The currency amounts are in: the one most orders used. */
  currency: string;
  /** Others used in this range, which revenue leaves out. */
  otherCurrencies: string[];
  totals: ReportMetrics;
  /** The same number of days just before. */
  previous: ReportMetrics;
  /** Owners only. */
  fees: DeliveryFees | null;
  /** Every day of the range. */
  days: ReportDay[];
  branches: (ReportMetrics & { branchId: string; name: string })[];
  channels: (ReportMetrics & { channel: string })[];
  /** Orders by weekday (1 = Monday … 7) and hour; hours without orders are left out. */
  hours: { weekday: number; hour: number; orders: number }[] | null;
  /** Deliveries per bucket of DELIVERY_TIME_BOUNDS, plus the open-ended last one. */
  deliveryTimes: number[] | null;
}

export interface OpsReport {
  from: string;
  to: string;
  currency: string;
  otherCurrencies: string[];
  totals: ReportMetrics & OpsMetrics;
  previous: ReportMetrics & OpsMetrics;
  days: ReportDay[];
  zones: (ReportMetrics & OpsMetrics & { zoneId: string; name: string })[];
  /** The busiest 20. */
  restaurants: (ReportMetrics & { organizationId: string; name: string })[];
}

export interface OpsMetrics {
  /** Deliveries dispatch handled. */
  dispatched: number;
  /** No courier took them within the time allowed. */
  unassigned: number;
  /** Hours couriers were clocked in, and hours of those spent on deliveries. */
  courierHours: number;
  busyHours: number;
  /** busyHours / courierHours, 0–1. */
  utilization: number | null;
}

// ---------------------------------------------------------------------------------------------
// The history insights imports once, from the services that own it (their /internal/analytics/*).
// ---------------------------------------------------------------------------------------------

export const analyticsPageQuery = z.object({
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

export interface AnalyticsPage<T> {
  rows: T[];
  /** Pass as `after`; null on the last page. */
  next: string | null;
}

interface AnalyticsRef {
  orderId: string;
  organizationId: string;
  branchId: string;
}

export interface AnalyticsOrder extends AnalyticsRef {
  channel: string;
  fulfillment: Fulfillment;
  status: OrderStatus;
  currency: string;
  totalMinor: number;
  createdAt: string;
  acceptedAt: string | null;
  promisedReadyAt: string | null;
  readyAt: string | null;
  /** Delivered, or collected by the customer. */
  completedAt: string | null;
  rating: number | null;
  ratedAt: string | null;
}

export interface AnalyticsDelivery extends AnalyticsRef {
  zone: AnalyticsZone | null;
  courierId: string | null;
  assignedAt: string | null;
  /** Delivered or failed. */
  endedAt: string | null;
  delivered: boolean;
  unassigned: boolean;
}

export interface AnalyticsZone {
  id: string;
  name: string;
  timezone: string;
}

/** One courier's time on one shift. */
export interface AnalyticsShift {
  shiftId: string;
  courierId: string;
  zone: AnalyticsZone;
  startedAt: string;
  endedAt: string | null;
}

export interface AnalyticsUsage extends AnalyticsRef {
  feeMinor: number;
  surchargeMinor: number;
}
