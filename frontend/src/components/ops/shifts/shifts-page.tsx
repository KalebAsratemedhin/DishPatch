'use client';

import type { Shift, Zone } from '@dishpatch/contracts';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Select } from '@dishpatch/ui/components/select';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dishpatch/ui/components/tabs';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  MapPinned,
  Plus,
  Send,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { useSearchParam } from '@/hooks/use-search-param';
import { zoneTime } from '@/lib/workforce';
import {
  useGenerateWeekMutation,
  useListShiftsQuery,
  useOpsZonesQuery,
  usePublishShiftsMutation,
} from '@/store/api/logistics-api';
import { ShiftDialog } from './shift-dialog';
import { ShiftSheet } from './shift-sheet';
import { Templates } from './templates';
import { addDays, dayLabel, localDate, mondayOf, todayIn, weekDates, weekWindow } from './week';

/** Ops: the week's shifts per zone, templates to fill it, and who's on each shift. */
export function ShiftsPage() {
  const zones = useOpsZonesQuery();
  const requested = useSearchParam('zone');
  const [zoneId, setZoneId] = useState<string | null>(null);

  if (zones.isLoading) return <FullPageSpinner />;
  const list = zones.data ?? [];
  const zone = list.find((z) => z.id === (zoneId ?? requested)) ?? list[0];

  return (
    <>
      <PageHeader
        title="Shifts"
        description="Plan each zone’s week, publish it, and see who’s covering."
        actions={
          list.length > 1 && zone ? (
            <Select
              aria-label="Zone"
              className="w-52"
              value={zone.id}
              onValueChange={setZoneId}
              options={list.map((z) => ({ value: z.id, label: z.name, description: z.city }))}
            />
          ) : undefined
        }
      />
      {!zone ? (
        <EmptyState
          icon={MapPinned}
          title="Add a zone first"
          description="Shifts belong to a delivery zone: the area couriers ride in."
          action={
            <Link href="/ops/zones" className={buttonVariants()}>
              Set up zones
            </Link>
          }
        />
      ) : (
        <Tabs defaultValue="week" key={zone.id}>
          <TabsList>
            <TabsTrigger value="week">
              <CalendarDays /> Week
            </TabsTrigger>
            <TabsTrigger value="templates">
              <CalendarRange /> Templates
            </TabsTrigger>
          </TabsList>
          <TabsContent value="week" className="mt-6">
            <Week zone={zone} />
          </TabsContent>
          <TabsContent value="templates" className="mt-6">
            <Templates zone={zone} />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}

function Week({ zone }: { zone: Zone }) {
  const today = todayIn(zone.timezone);
  const [monday, setMonday] = useState(() => mondayOf(today));
  const shifts = useListShiftsQuery(
    { zoneId: zone.id, ...weekWindow(monday) },
    { pollingInterval: 60_000, refetchOnFocus: true },
  );
  const [generate, generating] = useGenerateWeekMutation();
  const [publish, publishing] = usePublishShiftsMutation();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);

  const days = weekDates(monday);
  const inWeek = (shifts.data ?? []).filter((s) =>
    days.includes(localDate(s.startsAt, zone.timezone)),
  );
  const drafts = inWeek.filter((s) => s.status === 'draft' && new Date(s.endsAt) > new Date());
  const open = inWeek.find((s) => s.id === openId);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Previous week"
            onClick={() => setMonday(addDays(monday, -7))}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Next week"
            onClick={() => setMonday(addDays(monday, 7))}
          >
            <ChevronRight />
          </Button>
          <h2 className="ml-2 font-semibold">
            {dayLabel(monday, { day: 'numeric', month: 'short' })} –{' '}
            {dayLabel(addDays(monday, 6), { day: 'numeric', month: 'short', year: 'numeric' })}
          </h2>
          {monday !== mondayOf(today) && (
            <Button size="sm" variant="ghost" onClick={() => setMonday(mondayOf(today))}>
              This week
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={generating.isLoading}
            onClick={() =>
              void generate({ zoneId: zone.id, weekStart: monday })
                .unwrap()
                .then(({ created }) =>
                  toast.success(
                    created === 0
                      ? 'Nothing to add: the week already has its template shifts'
                      : `Added ${created} draft ${created === 1 ? 'shift' : 'shifts'}`,
                  ),
                )
                .catch((e: unknown) => toast.error(errorMessage(e)))
            }
          >
            <Wand2 /> Fill week from templates
          </Button>
          <Button
            disabled={drafts.length === 0 || publishing.isLoading}
            onClick={() =>
              void publish(drafts.map((s) => s.id))
                .unwrap()
                .then(({ published }) => toast.success(`Published ${published} shifts`))
                .catch((e: unknown) => toast.error(errorMessage(e)))
            }
          >
            <Send /> Publish {drafts.length > 0 ? drafts.length : ''} drafts
          </Button>
        </div>
      </div>

      {shifts.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : (
        <div className="grid gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-7">
          {days.map((date) => {
            const dayShifts = inWeek
              .filter((s) => localDate(s.startsAt, zone.timezone) === date)
              .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
            const past = date < today;
            return (
              <section
                key={date}
                className={cn(
                  'group/day flex min-h-40 flex-col gap-2 bg-card p-2',
                  past && 'bg-muted/40',
                )}
              >
                <h3 className="flex items-baseline justify-between px-1 pt-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    {dayLabel(date, { weekday: 'short' })}
                  </span>
                  <span
                    className={cn(
                      'flex size-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums',
                      date === today && 'bg-primary text-primary-foreground',
                    )}
                  >
                    {dayLabel(date, { day: 'numeric' })}
                  </span>
                </h3>
                {dayShifts.map((s) => (
                  <ShiftBlock
                    key={s.id}
                    shift={s}
                    timezone={zone.timezone}
                    onOpen={() => setOpenId(s.id)}
                  />
                ))}
                {!past && (
                  <button
                    type="button"
                    onClick={() => setCreating(date)}
                    className="mt-auto flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs text-muted-foreground opacity-60 transition hover:bg-muted hover:text-foreground hover:opacity-100 group-hover/day:opacity-100"
                  >
                    <Plus className="size-3.5" /> Shift
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Times are in {zone.timezone.replaceAll('_', ' ')}. Drafts are dashed: couriers can’t see
        them until you publish.
      </p>

      {open && <ShiftSheet zone={zone} shift={open} onClose={() => setOpenId(null)} />}
      {creating && <ShiftDialog zone={zone} date={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

function ShiftBlock({
  shift,
  timezone,
  onOpen,
}: {
  shift: Shift;
  timezone: string;
  onOpen: () => void;
}) {
  const short = shift.filled < shift.capacity;
  const live = shift.assignments.some((a) => a.status === 'clocked_in');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'grid gap-1 rounded-xl border p-2 text-left text-sm transition-colors hover:border-input-hover',
        shift.status === 'draft' && 'border-dashed bg-background',
        shift.status === 'published' && 'bg-primary/6 border-primary/25',
        shift.status === 'cancelled' && 'bg-muted text-muted-foreground line-through',
      )}
    >
      <span className="font-medium tabular-nums">
        {zoneTime(shift.startsAt, timezone)}–{zoneTime(shift.endsAt, timezone)}
      </span>
      <span className="flex items-center justify-between gap-1 text-xs">
        <span
          className={cn(
            'tabular-nums',
            shift.status === 'published' && short
              ? 'font-semibold text-warning'
              : 'text-muted-foreground',
          )}
        >
          {shift.filled}/{shift.capacity} couriers
        </span>
        {live && <span className="size-2 rounded-full bg-success" title="Couriers clocked in" />}
        {shift.status === 'draft' && <span className="text-muted-foreground">Draft</span>}
      </span>
    </button>
  );
}
