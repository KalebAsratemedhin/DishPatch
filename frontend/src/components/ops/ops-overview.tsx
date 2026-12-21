'use client';

import { PIPELINE_STATUSES } from '@dishpatch/contracts';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { ArrowRight, Bike, CalendarClock, FileClock, Route } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/page-header';
import { AVAILABILITY_LABELS, STATUS_LABELS } from '@/lib/workforce';
import { useWorkforceStatsQuery } from '@/store/api/logistics-api';

/** Ops home: who's on the road, who's waiting on us, and today's coverage. */
export function OpsOverview() {
  const stats = useWorkforceStatsQuery(undefined, {
    pollingInterval: 30_000,
    refetchOnFocus: true,
  });
  return (
    <>
      <PageHeader title="Ops console" description="Couriers, shifts and, soon, dispatch." />
      {stats.isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : !stats.data ? (
        <p className="text-destructive">{errorMessage(stats.error)}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card
            title="On the road now"
            icon={Bike}
            href="/ops/couriers"
            className="bg-espresso text-cream lg:row-span-2"
          >
            <p className="font-heading text-6xl font-semibold tabular-nums">
              {stats.data.byAvailability.available + stats.data.byAvailability.on_delivery}
            </p>
            <p className="text-cream/70">couriers available or delivering</p>
            <ul className="mt-6 grid gap-2">
              {(['available', 'on_delivery', 'break', 'offline'] as const).map((a) => (
                <li
                  key={a}
                  className="flex items-center justify-between border-b border-cream/10 pb-2"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn('size-2 rounded-full', {
                        'bg-success': a === 'available',
                        'bg-saffron': a === 'on_delivery',
                        'bg-warning': a === 'break',
                        'bg-cream/30': a === 'offline',
                      })}
                    />
                    {AVAILABILITY_LABELS[a]}
                  </span>
                  <span className="tabular-nums">{stats.data!.byAvailability[a]}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Today’s shifts" icon={CalendarClock} href="/ops/shifts">
            <p className="font-heading text-4xl font-semibold tabular-nums">
              {stats.data.shiftsToday.total}
            </p>
            <p className="text-sm text-muted-foreground">
              {stats.data.shiftsToday.couriersOnShift} couriers clocked in
            </p>
            {stats.data.shiftsToday.underStaffed > 0 && (
              <p className="mt-3 rounded-xl bg-warning/12 px-3 py-2 text-sm font-medium text-warning">
                {stats.data.shiftsToday.underStaffed} short of couriers
              </p>
            )}
          </Card>
          <Card title="Waiting on us" icon={FileClock} href="/ops/couriers">
            <p className="font-heading text-4xl font-semibold tabular-nums">
              {stats.data.documentsToReview}
            </p>
            <p className="text-sm text-muted-foreground">documents to review</p>
          </Card>
          <Card title="Onboarding" icon={Route} href="/ops/couriers" className="lg:col-span-2">
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PIPELINE_STATUSES.map((s, i) => (
                <li key={s} className="rounded-xl bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">
                    {i + 1}. {STATUS_LABELS[s]}
                  </p>
                  <p className="font-heading text-2xl font-semibold tabular-nums">
                    {stats.data!.byStatus[s]}
                  </p>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-muted-foreground">
              {stats.data.byStatus.active} active · {stats.data.byStatus.suspended} suspended
            </p>
          </Card>
        </div>
      )}
    </>
  );
}

function Card({
  title,
  icon: Icon,
  href,
  className,
  children,
}: {
  title: string;
  icon: typeof Bike;
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group grid content-start gap-1 rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md',
        className,
      )}
    >
      <span className="mb-3 flex items-center justify-between text-sm font-medium opacity-80">
        <span className="flex items-center gap-2">
          <Icon className="size-4" /> {title}
        </span>
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
      {children}
    </Link>
  );
}
