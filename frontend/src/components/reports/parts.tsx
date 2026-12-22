'use client';

import type { ReportDay, ReportMetrics } from '@dishpatch/contracts';
import { Card } from '@dishpatch/ui/components/card';
import { DatePicker } from '@dishpatch/ui/components/date-picker';
import { Select } from '@dishpatch/ui/components/select';
import { Tabs, TabsList, TabsTrigger } from '@dishpatch/ui/components/tabs';
import { cn } from '@dishpatch/ui/lib/utils';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  addDays,
  longDay,
  METRICS,
  rangeOf,
  today,
  type Metric,
  type Preset,
  type Range,
} from '@/lib/reports';
import { TrendChart } from './trend-chart';

const PRESETS: { value: Preset; label: string }[] = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 365 days' },
  { value: 'month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'custom', label: 'Custom dates' },
];

/** The days a report covers: a preset, or two dates. `earliest`: as far as the plan goes back. */
export function RangePicker({
  range,
  onChange,
  earliest,
}: {
  range: Range;
  onChange: (range: Range) => void;
  earliest?: string;
}) {
  const oldest = earliest ?? addDays(today(), -5 * 366);
  return (
    <>
      <Select
        aria-label="Dates"
        className="w-44"
        value={range.preset}
        options={PRESETS.map((preset) => ({
          ...preset,
          disabled: rangeOf(preset.value, range).from < oldest,
          ...(rangeOf(preset.value, range).from < oldest
            ? { description: 'Not in your plan' }
            : {}),
        }))}
        onValueChange={(preset) => onChange(rangeOf(preset, range))}
      />
      {range.preset === 'custom' && (
        <div className="flex items-center gap-2">
          <DatePicker
            className="w-40"
            value={range.from}
            min={oldest}
            max={today()}
            onChange={(from) => {
              if (!from) return;
              // Keeps the range the right way round and within a year.
              const last = addDays(from, 365);
              const to = range.to < from ? from : range.to > last ? last : range.to;
              onChange({ ...range, from, to });
            }}
          />
          <span className="text-muted-foreground">to</span>
          <DatePicker
            className="w-40"
            value={range.to}
            min={range.from}
            max={[addDays(range.from, 365), today()].sort()[0]}
            onChange={(to) => to && onChange({ ...range, to })}
          />
        </div>
      )}
    </>
  );
}

export function Panel({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn('gap-0 px-6 py-5', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** Rates and ratings change by a difference; everything else in percent. */
const isRate = (metric: Pick<Metric, 'format'>) => metric.format(0.5, 'USD').includes('%');
const byDifference = (metric: Pick<Metric, 'format' | 'id'>) =>
  isRate(metric) || metric.id === 'rating';

/** How a figure moved since the period before: relative, or in points for rates. */
function Change({ metric, now, before }: { metric: Metric; now: number; before: number }) {
  const change = byDifference(metric) ? now - before : (now - before) / before;
  const text = isRate(metric)
    ? `${Math.abs(change * 100).toFixed(1)} pts`
    : metric.id === 'rating'
      ? Math.abs(change).toFixed(1)
      : `${Math.abs(change * 100).toFixed(0)}%`;
  if (Number.parseFloat(text) === 0) return <>About the same as the period before</>;
  const Arrow = change > 0 ? ArrowUp : ArrowDown;
  const better = change > 0 === (metric.good === 'up');
  return (
    <>
      <span
        className={cn(
          'font-medium whitespace-nowrap',
          better ? 'text-success' : 'text-destructive',
        )}
      >
        <Arrow className="mr-0.5 inline size-3.5 align-[-0.15em]" aria-hidden />
        <span className="sr-only">{change > 0 ? 'Up' : 'Down'} </span>
        {text}
      </span>{' '}
      on the period before
    </>
  );
}

export function Kpi<M extends ReportMetrics>({
  metric,
  totals,
  previous,
  currency,
  hint,
}: {
  metric: Omit<Metric, 'of'> & { of: (m: M) => number | null };
  totals: M;
  previous: M;
  currency: string;
  hint?: string;
}) {
  const now = metric.of(totals);
  const before = metric.of(previous);
  return (
    <Card className="gap-1 px-4 py-4 sm:px-5">
      <p className="text-sm text-muted-foreground">{metric.label}</p>
      <p className="text-2xl font-semibold">{metric.format(now, currency)}</p>
      <p className="text-xs text-muted-foreground">
        {now !== null && before !== null && (before > 0 || byDifference(metric)) ? (
          <Change metric={metric as Metric} now={now} before={before} />
        ) : (
          'Nothing to compare with before'
        )}
      </p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

const TRENDS: Metric[] = [METRICS.orders, METRICS.revenue, METRICS.delivery, METRICS.onTime];

/** Day by day, one figure at a time, as a line or as a table. */
export function Trends({ days, currency }: { days: ReportDay[]; currency: string }) {
  const [id, setId] = useState(METRICS.orders.id);
  const metric = TRENDS.find((m) => m.id === id)!;
  return (
    <Panel
      title="Day by day"
      action={
        <Tabs
          className="max-w-full min-w-0"
          value={id}
          onValueChange={(value) => setId(String(value))}
        >
          <TabsList aria-label="Figure">
            {TRENDS.map((m) => (
              <TabsTrigger key={m.id} value={m.id}>
                {m.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      }
    >
      <TrendChart days={days} metric={metric} currency={currency} />
      <details className="mt-4 border-t pt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Show as a table
        </summary>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full tabular-nums">
            <thead className="sticky top-0 bg-card text-left text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-4 font-medium">Day</th>
                {TRENDS.map((m) => (
                  <th key={m.id} className="px-2 py-1.5 text-right font-medium">
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date} className="border-t">
                  <th className="py-1.5 pr-4 text-left font-normal whitespace-nowrap">
                    {longDay(day.date)}
                  </th>
                  {TRENDS.map((m) => (
                    <td key={m.id} className="px-2 py-1.5 text-right">
                      {m.format(m.of(day), currency)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Panel>
  );
}

export interface Column<Row> {
  id: string;
  label: string;
  of: (row: Row) => number | null;
  format: (value: number | null) => string;
}

export const metricColumns = (metrics: Metric[], currency: string): Column<ReportMetrics>[] =>
  metrics.map((m) => ({
    id: m.id,
    label: m.label,
    of: m.of,
    format: (value) => m.format(value, currency),
  }));

/**
 * Rows to compare by any column (click a heading). The column sorted by gets a bar, so
 * differences show at a glance.
 */
export function ComparisonTable<Row extends { name: string }>({
  label,
  rows,
  columns,
  rowKey,
}: {
  label: string;
  rows: Row[];
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
}) {
  const [sort, setSort] = useState({ id: columns[0]!.id, descending: true });
  const by = columns.find((c) => c.id === sort.id) ?? columns[0]!;
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [by.of(a), by.of(b)];
    // Rows without the figure go last, either way.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (sort.descending ? y - x : x - y) || a.name.localeCompare(b.name);
  });
  const highest = Math.max(0, ...rows.map((row) => by.of(row) ?? 0));
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-xl text-sm">
        <caption className="sr-only">{label}</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-2 pr-4 text-left font-medium">{label}</th>
            {columns.map((column) => {
              const active = column.id === by.id;
              const Arrow = sort.descending ? ArrowDown : ArrowUp;
              return (
                <th
                  key={column.id}
                  aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}
                  className="p-0 font-medium"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort({ id: column.id, descending: active ? !sort.descending : true })
                    }
                    className={cn(
                      'ml-auto flex cursor-pointer items-center gap-1 rounded-md px-2 py-2 whitespace-nowrap outline-none hover:text-foreground focus-visible:ring-4 focus-visible:ring-ring/25',
                      active && 'text-foreground',
                    )}
                  >
                    {active && <Arrow className="size-3.5" aria-hidden />}
                    {column.label}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={rowKey(row)} className="border-t">
              <th className="max-w-56 truncate py-2.5 pr-4 text-left font-medium">{row.name}</th>
              {columns.map((column) => {
                const value = column.of(row);
                return (
                  <td key={column.id} className="px-2 py-2.5 text-right tabular-nums">
                    {column.format(value)}
                    {column.id === by.id && (
                      <span className="mt-1 ml-auto block h-1.5 w-24" aria-hidden>
                        <span
                          className="ml-auto block h-full rounded-l-[4px] bg-chart-1"
                          style={{ width: `${highest ? ((value ?? 0) / highest) * 100 : 0}%` }}
                        />
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Says that revenue isn't everything when restaurants sold in several currencies. */
export function CurrencyNote({ currency, others }: { currency: string; others: string[] }) {
  if (others.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Amounts are in {currency}. Orders in {others.join(', ')} are counted, but their revenue isn’t
      included.
    </p>
  );
}

/** While new figures load, the old ones stay, dimmed. */
export function Refreshing({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div
      aria-busy={busy}
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] gap-6 transition-opacity',
        busy && 'pointer-events-none opacity-50',
      )}
    >
      {children}
    </div>
  );
}
