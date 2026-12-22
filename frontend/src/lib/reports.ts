import type { ReportMetrics } from '@dishpatch/contracts';
import { formatMoney } from '@dishpatch/ui/lib/money';

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** A report's dates are plain days ("YYYY-MM-DD"), handled as UTC midnights. */
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const today = (now = new Date()) =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export type Preset = '7' | '30' | '90' | 'month' | 'last-month' | '365' | 'custom';
export interface Range {
  preset: Preset;
  from: string;
  to: string;
}

/** The days a preset covers. "Custom" keeps the ones chosen before. */
export function rangeOf(preset: Preset, current: Range): Range {
  const to = today();
  const monthStart = `${to.slice(0, 8)}01`;
  switch (preset) {
    case 'custom':
      return { ...current, preset };
    case 'month':
      return { preset, from: monthStart, to };
    case 'last-month': {
      const end = addDays(monthStart, -1);
      return { preset, from: `${end.slice(0, 8)}01`, to: end };
    }
    default:
      return { preset, from: addDays(to, 1 - Number(preset)), to };
  }
}

export const initialRange = (): Range => rangeOf('7', { preset: '7', from: '', to: '' });

const dayFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const longFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export const shortDay = (date: string) => dayFormat.format(new Date(date));
export const longDay = (date: string) => longFormat.format(new Date(date));

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const none = '—';

export const count = (n: number) => whole.format(n);
export const percent = (rate: number | null) =>
  rate === null
    ? none
    : new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format(rate);
export const minutes = (value: number | null) =>
  value === null ? none : `${whole.format(value)} min`;
export const money = (minor: number | null, currency: string) =>
  minor === null ? none : formatMoney(minor, currency);
/** Short numbers for axes: full up to 9,999, then 10K. */
export const axisNumber = (n: number) =>
  Math.abs(n) >= 10_000 ? compact.format(n) : n.toLocaleString(undefined);

export interface Metric {
  id: string;
  label: string;
  /** Null: nothing to measure. */
  of: (m: ReportMetrics) => number | null;
  format: (value: number | null, currency: string) => string;
  /** Whether more is better, worse, or neither. */
  good: 'up' | 'down';
}

export const METRICS = {
  orders: {
    id: 'orders',
    label: 'Orders',
    of: (m) => m.orders,
    format: (v) => (v === null ? none : count(v)),
    good: 'up',
  },
  revenue: {
    id: 'revenue',
    label: 'Revenue',
    of: (m) => m.revenueMinor,
    format: money,
    good: 'up',
  },
  average: {
    id: 'average',
    label: 'Average order',
    of: (m) => m.averageOrderMinor,
    format: money,
    good: 'up',
  },
  prep: { id: 'prep', label: 'Prep time', of: (m) => m.prepMinutes, format: minutes, good: 'down' },
  prepOnTime: {
    id: 'prepOnTime',
    label: 'Ready on time',
    of: (m) => m.prepOnTimeRate,
    format: percent,
    good: 'up',
  },
  delivery: {
    id: 'delivery',
    label: 'Delivery time',
    of: (m) => m.deliveryMinutes,
    format: minutes,
    good: 'down',
  },
  onTime: {
    id: 'onTime',
    label: 'Delivered on time',
    of: (m) => m.onTimeRate,
    format: percent,
    good: 'up',
  },
  lost: {
    id: 'lost',
    label: 'Lost orders',
    of: (m) => (m.orders === 0 ? null : (m.rejected + m.cancelled + m.failed) / m.orders),
    format: percent,
    good: 'down',
  },
  rating: {
    id: 'rating',
    label: 'Rating',
    of: (m) => m.rating,
    format: (v) => (v === null ? none : v.toFixed(1)),
    good: 'up',
  },
} satisfies Record<string, Metric>;
