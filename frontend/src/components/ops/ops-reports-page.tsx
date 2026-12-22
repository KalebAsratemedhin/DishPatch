'use client';

import { ON_TIME_GRACE_MINUTES, type OpsMetrics, type OpsReport } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import {
  ComparisonTable,
  CurrencyNote,
  Kpi,
  metricColumns,
  Panel,
  RangePicker,
  Refreshing,
  Trends,
  type Column,
} from '@/components/reports/parts';
import { count, initialRange, METRICS, percent } from '@/lib/reports';
import { useOpsReportQuery } from '@/store/api/analytics-api';

type Totals = OpsReport['totals'];

const UTILIZATION = {
  id: 'utilization',
  label: 'Courier utilization',
  of: (m: Totals) => m.utilization,
  format: percent,
  good: 'up' as const,
};
const UNASSIGNED = {
  id: 'unassigned',
  label: 'No courier in time',
  of: (m: Totals) => (m.dispatched === 0 ? null : m.unassigned / m.dispatched),
  format: percent,
  good: 'down' as const,
};
const KPIS = [
  METRICS.orders,
  METRICS.onTime,
  UTILIZATION,
  UNASSIGNED,
  METRICS.delivery,
  METRICS.prepOnTime,
  METRICS.lost,
  METRICS.rating,
];

const hours = (value: number | null) => `${count(value ?? 0)} h`;
const zoneColumns: Column<OpsMetrics>[] = [
  { id: 'utilization', label: 'Utilization', of: (z) => z.utilization, format: percent },
  { id: 'courierHours', label: 'Clocked in', of: (z) => z.courierHours, format: hours },
  { id: 'busyHours', label: 'Delivering', of: (z) => z.busyHours, format: hours },
  { id: 'dispatched', label: 'Dispatched', of: (z) => z.dispatched, format: (v) => count(v ?? 0) },
  { id: 'unassigned', label: 'No courier', of: (z) => z.unassigned, format: (v) => count(v ?? 0) },
];

/** Volume, service levels and how busy couriers are, across every restaurant. */
export function OpsReportsPage() {
  const [range, setRange] = useState(initialRange);
  const report = useOpsReportQuery(
    { from: range.from, to: range.to },
    { pollingInterval: 60_000, skipPollingIfUnfocused: true },
  );
  return (
    <>
      <PageHeader
        title="Reports"
        description="The whole platform, by the day orders were placed."
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <RangePicker range={range} onChange={setRange} />
      </div>
      {report.isError && !report.isFetching ? (
        <FullPageMessage
          title="We couldn’t load this report"
          description={errorMessage(report.error)}
          action={<Button onClick={() => report.refetch()}>Try again</Button>}
        />
      ) : report.data ? (
        <Refreshing busy={!report.currentData}>
          <Body report={report.data} />
        </Refreshing>
      ) : (
        <FullPageSpinner />
      )}
    </>
  );
}

function Body({ report }: { report: OpsReport }) {
  const { currency, totals, previous } = report;
  return (
    <>
      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {KPIS.map((metric) => (
          <Kpi
            key={metric.id}
            metric={metric}
            totals={totals}
            previous={previous}
            currency={currency}
          />
        ))}
      </section>
      <CurrencyNote currency={currency} others={report.otherCurrencies} />
      <Trends days={report.days} currency={currency} />
      <Panel title="Zones" description="Choose a heading to compare by it.">
        {report.zones.length > 0 ? (
          <ComparisonTable
            label="Zone"
            rows={report.zones}
            columns={[
              ...zoneColumns,
              ...metricColumns([METRICS.onTime, METRICS.delivery], currency),
            ]}
            rowKey={(row) => row.zoneId}
          />
        ) : (
          <p className="text-muted-foreground">No deliveries or shifts yet.</p>
        )}
      </Panel>
      <Panel title="Busiest restaurants" description="Up to 20, by orders.">
        {report.restaurants.length > 0 ? (
          <ComparisonTable
            label="Restaurant"
            rows={report.restaurants}
            columns={metricColumns(
              [
                METRICS.orders,
                METRICS.revenue,
                METRICS.prepOnTime,
                METRICS.onTime,
                METRICS.lost,
                METRICS.rating,
              ],
              currency,
            )}
            rowKey={(row) => row.organizationId}
          />
        ) : (
          <p className="text-muted-foreground">No orders in these days.</p>
        )}
      </Panel>
      <p className="text-sm text-muted-foreground">
        Utilization is time on deliveries out of time clocked in. On time means up to{' '}
        {ON_TIME_GRACE_MINUTES} minutes after the time first promised. Shifts count on the day they
        start.
      </p>
    </>
  );
}
