'use client';

import type { ServiceHours } from '@dishpatch/contracts';
import { CalendarClock } from 'lucide-react';
import { ServiceHoursEditor, sortHours } from '@/components/branches/service-hours-editor';
import { Switch } from '@/components/ui/switch';
import { formatTime } from '@/lib/time';

const BREAKFAST: ServiceHours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day,
  opens: '07:00',
  closes: '11:00',
}));

/** "Whenever the branch is open", or only at set times (breakfast, lunch specials…). */
export function ScheduleField({
  value,
  onChange,
  noun,
}: {
  value: ServiceHours | null;
  onChange: (value: ServiceHours | null) => void;
  /** "category" or "item". */
  noun: string;
}) {
  const limited = value !== null;
  return (
    <div className="grid gap-3 rounded-2xl border bg-muted/25 p-4">
      <label className="flex cursor-pointer items-start gap-3">
        <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="grid flex-1 gap-0.5">
          <span className="text-sm font-medium">Only at certain times</span>
          <span className="text-sm text-muted-foreground">
            {limited
              ? `Customers can order this ${noun} only in these hours (branch time).`
              : `Off: the ${noun} is served whenever the branch is open.`}
          </span>
        </span>
        <Switch
          checked={limited}
          onCheckedChange={(on) => onChange(on ? (value ?? BREAKFAST) : null)}
          aria-label="Only at certain times"
        />
      </label>
      {limited && (
        <ServiceHoursEditor value={value} onChange={(hours) => onChange(sortHours(hours))} />
      )}
    </div>
  );
}

/** "7–11 AM" style summary of a schedule, for badges. */
export function scheduleSummary(schedule: ServiceHours): string {
  const ranges = new Set(schedule.map((r) => `${r.opens}-${r.closes}`));
  if (ranges.size === 1) {
    const [range] = schedule;
    const days = new Set(schedule.map((r) => r.day)).size;
    const time = `${formatTime(range!.opens, { short: true })}–${formatTime(range!.closes, { short: true })}`;
    return days === 7 ? time : `${time} · ${days} day${days === 1 ? '' : 's'}`;
  }
  return 'Set times';
}
