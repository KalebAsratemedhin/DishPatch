'use client';

import {
  BASIC_REPORT_DAYS,
  ON_TIME_GRACE_MINUTES,
  type MerchantReport,
} from '@dishpatch/contracts';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Select } from '@dishpatch/ui/components/select';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { PageHeader } from '@/components/page-header';
import { useActiveOrganization } from '@/hooks/use-organization';
import { channelLabel } from '@/lib/orders';
import { addDays, count, initialRange, METRICS, today } from '@/lib/reports';
import { useExportReportMutation, useReportQuery } from '@/store/api/analytics-api';
import { useListBranchesQuery } from '@/store/api/organization-api';
import { BarList, DeliveryTimes } from './bars';
import {
  ComparisonTable,
  CurrencyNote,
  Kpi,
  metricColumns,
  Panel,
  RangePicker,
  Refreshing,
  Trends,
} from './parts';
import { PeakHours } from './peak-hours';

const KPIS = [
  METRICS.orders,
  METRICS.revenue,
  METRICS.average,
  METRICS.rating,
  METRICS.prep,
  METRICS.delivery,
  METRICS.onTime,
  METRICS.lost,
];
const COMPARED = [
  METRICS.revenue,
  METRICS.orders,
  METRICS.average,
  METRICS.prep,
  METRICS.delivery,
  METRICS.onTime,
  METRICS.lost,
  METRICS.rating,
];
const ALL = 'all';

/** How the restaurant did over a range of days, and how its branches compare. */
export function ReportsPage() {
  const { active } = useActiveOrganization();
  const org = active!;
  const isOwner = org.role === 'org_owner';
  const allowed = isOwner || org.role === 'branch_manager';
  const [range, setRange] = useState(initialRange);
  const [branch, setBranch] = useState(ALL);
  const branches = useListBranchesQuery(org.id, { skip: !isOwner });
  // A branch of the organization looked at before means nothing here.
  const branchId = branches.data?.some((b) => b.id === branch) ? branch : undefined;
  const query = { organizationId: org.id, from: range.from, to: range.to, branchId };
  const report = useReportQuery(query, {
    skip: !allowed,
    pollingInterval: 60_000,
    skipPollingIfUnfocused: true,
  });
  const [exportCsv, exporting] = useExportReportMutation();
  // The previous report stays up while the next one loads, unless it's another restaurant's.
  const sameOrganization = report.originalArgs?.organizationId === org.id;
  const shown = report.currentData ?? (sameOrganization ? report.data : undefined);
  const basic = shown?.analytics === 'basic';

  const download = () =>
    exportCsv(query)
      .unwrap()
      .then((url) => {
        const link = document.createElement('a');
        link.href = url;
        link.download = `dishpatch-${range.from}-to-${range.to}.csv`;
        link.click();
        // Not at once: some browsers are still reading it.
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));

  return (
    <RoleGate allow={['org_owner', 'branch_manager']}>
      <PageHeader
        title="Reports"
        description="Orders, revenue and service, by the day each order was placed."
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <RangePicker
          range={range}
          onChange={setRange}
          earliest={basic ? addDays(today(), 1 - BASIC_REPORT_DAYS) : undefined}
        />
        {(branches.data?.length ?? 0) > 1 && (
          <Select
            aria-label="Branch"
            className="w-48"
            value={branchId ?? ALL}
            options={[
              { value: ALL, label: 'All branches' },
              ...branches.data!.map((b) => ({ value: b.id, label: b.name })),
            ]}
            onValueChange={setBranch}
          />
        )}
        {shown && !basic && (
          <Button
            variant="outline"
            className="sm:ml-auto"
            onClick={download}
            disabled={exporting.isLoading}
          >
            <Download /> {exporting.isLoading ? 'Preparing…' : 'Export CSV'}
          </Button>
        )}
      </div>
      {report.isError && !report.isFetching ? (
        <FullPageMessage
          title="We couldn’t load this report"
          description={errorMessage(report.error)}
          action={<Button onClick={() => report.refetch()}>Try again</Button>}
        />
      ) : shown ? (
        <Refreshing busy={!report.currentData}>
          <ReportBody report={shown} isOwner={isOwner} />
        </Refreshing>
      ) : (
        <FullPageSpinner />
      )}
    </RoleGate>
  );
}

function ReportBody({ report, isOwner }: { report: MerchantReport; isOwner: boolean }) {
  const { currency, totals, previous, fees } = report;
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
            hint={
              metric.id === 'rating' && totals.ratings > 0
                ? `From ${count(totals.ratings)} ${totals.ratings === 1 ? 'rating' : 'ratings'}`
                : metric.id === 'lost' && totals.orders > 0
                  ? `${count(totals.rejected)} rejected, ${count(totals.cancelled)} cancelled, ${count(totals.failed)} not delivered`
                  : undefined
            }
          />
        ))}
      </section>
      <CurrencyNote currency={currency} others={report.otherCurrencies} />
      <Trends days={report.days} currency={currency} />
      {report.branches.length > 1 && (
        <Panel title="Branches" description="Choose a heading to compare by it.">
          <ComparisonTable
            label="Branch"
            rows={report.branches}
            columns={metricColumns(COMPARED, currency)}
            rowKey={(row) => row.branchId}
          />
        </Panel>
      )}
      {report.hours && (
        <Panel title="Peak hours" description="Orders placed, in each branch’s local time.">
          <PeakHours hours={report.hours} />
        </Panel>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {report.deliveryTimes && (
          <Panel title="Delivery times">
            <DeliveryTimes buckets={report.deliveryTimes} />
          </Panel>
        )}
        <Panel title="Where orders come from">
          <BarList
            rows={report.channels.map((c) => ({ name: channelLabel(c.channel), value: c.orders }))}
          />
        </Panel>
        {/* Only for periods when deliveries were billed to restaurants. */}
        {fees && fees.feesMinor + fees.surchargesMinor > 0 && (
          <Panel title="Delivery costs">
            <dl className="grid gap-2 text-sm">
              <Cost
                label={`Fees for ${count(fees.deliveries)} ${fees.deliveries === 1 ? 'delivery' : 'deliveries'}`}
                value={formatMoney(fees.feesMinor, fees.currency)}
              />
              <Cost
                label="Distance and zone surcharges"
                value={formatMoney(fees.surchargesMinor, fees.currency)}
              />
              <Cost
                strong
                label="Total"
                value={formatMoney(fees.feesMinor + fees.surchargesMinor, fees.currency)}
              />
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">
              Before the deliveries your plan includes, which come off your invoice. See{' '}
              <Link href="/dashboard/billing" className="underline underline-offset-4">
                Billing
              </Link>
              .
            </p>
          </Panel>
        )}
      </div>
      {report.analytics === 'basic' && (
        <Panel
          title="See more with a bigger plan"
          description={`Peak hours, delivery times, CSV export, and up to a year of history. Your plan’s reports go back ${BASIC_REPORT_DAYS} days.`}
        >
          {isOwner && (
            <Link href="/dashboard/billing" className={buttonVariants({ className: 'w-fit' })}>
              Compare plans
            </Link>
          )}
        </Panel>
      )}
      <p className="text-sm text-muted-foreground">
        Revenue counts completed orders. Food and deliveries up to {ON_TIME_GRACE_MINUTES} minutes
        after the promised time are on time. “Delivered on time” covers deliveries by Dishpatch
        couriers. Figures update within a couple of minutes.
      </p>
    </>
  );
}

function Cost({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'border-t pt-2 font-semibold' : ''}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
