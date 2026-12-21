'use client';

import type { CourierShift } from '@dishpatch/contracts';
import { cn } from '@dishpatch/ui/lib/utils';
import type { ReactNode } from 'react';
import { shiftHours, zoneDate } from '@/lib/workforce';

/** One shift, for the courier. */
export function ShiftCard({
  shift,
  action,
  highlight,
}: {
  shift: CourierShift;
  action?: ReactNode;
  highlight?: boolean;
}) {
  const start = new Date(shift.startsAt);
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3.5',
        highlight && 'border-primary/50 bg-primary/5',
      )}
    >
      <span className="flex w-12 shrink-0 flex-col items-center rounded-xl bg-muted py-1.5 leading-tight">
        <span className="text-[0.65rem] font-semibold text-muted-foreground uppercase">
          {start.toLocaleDateString(undefined, { weekday: 'short', timeZone: shift.timezone })}
        </span>
        <span className="font-heading text-lg font-semibold tabular-nums">
          {start.toLocaleDateString(undefined, { day: 'numeric', timeZone: shift.timezone })}
        </span>
      </span>
      <div className="min-w-0 flex-[1_1_10rem]">
        <p className="font-medium tabular-nums">
          {shiftHours(shift.startsAt, shift.endsAt, shift.timezone)}
        </p>
        <p className="text-sm text-balance text-muted-foreground">
          {shift.zoneName} · {zoneDate(shift.startsAt, shift.timezone, { weekday: 'long' })}
          {shift.assignment === null &&
            ` · ${shift.spotsLeft} ${shift.spotsLeft === 1 ? 'spot' : 'spots'} left`}
        </p>
        {shift.notes && <p className="mt-0.5 text-sm">{shift.notes}</p>}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </div>
  );
}
