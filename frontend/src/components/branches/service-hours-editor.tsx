'use client';

import type { ServiceHours } from '@dishpatch/contracts';
import { ArrowRight, Copy, Plus, X } from 'lucide-react';
import { FieldError } from '@dishpatch/ui/components/field';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { Switch } from '@dishpatch/ui/components/switch';
import { TimePicker } from '@dishpatch/ui/components/time-picker';
import { formatTime } from '@dishpatch/ui/lib/time';
import { cn } from '@dishpatch/ui/lib/utils';
import { formatDuration, toMinutes } from './hours';

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
/** Shown Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [6, 0];

const everyDay = (days: number[], ranges: [string, string][]): ServiceHours =>
  days.flatMap((day) => ranges.map(([opens, closes]) => ({ day, opens, closes })));

export const DEFAULT_HOURS: ServiceHours = everyDay([1, 2, 3, 4, 5, 6], [['11:00', '22:00']]);

/** Common opening patterns to start from. */
export const HOURS_PRESETS = [
  {
    label: 'Lunch & dinner',
    description: 'Mon–Sat, 11:30 AM–2:30 PM and 5:30–10 PM',
    hours: everyDay(
      [1, 2, 3, 4, 5, 6],
      [
        ['11:30', '14:30'],
        ['17:30', '22:00'],
      ],
    ),
  },
  {
    label: 'All day',
    description: 'Every day, 10 AM–10 PM',
    hours: everyDay([0, 1, 2, 3, 4, 5, 6], [['10:00', '22:00']]),
  },
  {
    label: 'Evenings',
    description: 'Tue–Sun, 5–11 PM',
    hours: everyDay([0, 2, 3, 4, 5, 6], [['17:00', '23:00']]),
  },
];

export const sortHours = (hours: ServiceHours) =>
  [...hours].sort((a, b) => a.day - b.day || a.opens.localeCompare(b.opens));

/** What's wrong with a day's ranges, if anything. */
function problemWith(ranges: ServiceHours): string | null {
  if (ranges.some((r) => r.closes <= r.opens)) return 'Closing time must be after opening time.';
  const byStart = [...ranges].sort((a, b) => a.opens.localeCompare(b.opens));
  if (byStart.some((r, i) => i > 0 && r.opens < byStart[i - 1]!.closes))
    return 'These hours overlap.';
  return null;
}

/** Weekly opening hours: each day closed, or open for one or more ranges (e.g. lunch, dinner). */
export function ServiceHoursEditor({
  value,
  onChange,
  disabled,
  today,
}: {
  value: ServiceHours;
  onChange: (hours: ServiceHours) => void;
  disabled?: boolean;
  /** Highlights this weekday (0 = Sunday). */
  today?: number;
}) {
  const rangesOf = (day: number) => value.filter((r) => r.day === day);
  const replaceDay = (day: number, ranges: ServiceHours) =>
    onChange(sortHours([...value.filter((r) => r.day !== day), ...ranges]));

  function copyTo(from: number, days: number[]) {
    const ranges = rangesOf(from);
    onChange(
      sortHours([
        ...value.filter((r) => !days.includes(r.day)),
        ...days.flatMap((d) => ranges.map((r) => ({ ...r, day: d }))),
      ]),
    );
  }

  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
      {WEEK.map((day) => {
        const ranges = rangesOf(day);
        const open = ranges.length > 0;
        const problem = open ? problemWith(ranges) : null;
        const name = DAY_NAMES[day]!;
        return (
          <li
            key={day}
            className={cn(
              'grid gap-3 px-4 py-3.5 transition-colors sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-start sm:px-5',
              !open && 'bg-muted/35',
            )}
          >
            <label className="flex h-10 cursor-pointer items-center gap-3">
              <Switch
                checked={open}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  replaceDay(day, checked ? [{ day, opens: '11:00', closes: '22:00' }] : [])
                }
                aria-label={`Open on ${name}`}
              />
              <span className={cn('font-medium', !open && 'text-muted-foreground')}>{name}</span>
              {today === day && (
                <Badge size="sm" variant="primary">
                  Today
                </Badge>
              )}
            </label>

            {open ? (
              <div className="grid gap-2">
                {ranges.map((range, index) => {
                  const minutes = toMinutes(range.closes) - toMinutes(range.opens);
                  const update = (patch: Partial<typeof range>) =>
                    replaceDay(
                      day,
                      ranges.map((r, i) => (i === index ? { ...r, ...patch } : r)),
                    );
                  return (
                    <div key={index} className="flex flex-wrap items-center gap-2">
                      <div
                        className={cn(
                          'inline-flex h-10 items-center gap-0.5 rounded-xl border border-input bg-input-bg px-1 shadow-xs transition-[border-color,box-shadow] has-data-popup-open:border-primary has-data-popup-open:ring-4 has-data-popup-open:ring-primary/15 hover:border-input-hover',
                          problem && 'border-destructive/60',
                        )}
                      >
                        <TimePicker
                          variant="inline"
                          aria-label={`${name} opens`}
                          value={range.opens}
                          disabled={disabled}
                          onChange={(opens) => update({ opens })}
                        />
                        <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        <TimePicker
                          variant="inline"
                          endOfDay
                          aria-label={`${name} closes`}
                          value={range.closes}
                          disabled={disabled}
                          onChange={(closes) => update({ closes })}
                        />
                      </div>
                      {minutes > 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatDuration(minutes)}
                        </span>
                      )}
                      {ranges.length > 1 && !disabled && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${formatTime(range.opens)}–${formatTime(range.closes)} on ${name}`}
                          onClick={() =>
                            replaceDay(
                              day,
                              ranges.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <X />
                        </Button>
                      )}
                    </div>
                  );
                })}
                {problem && <FieldError>{problem}</FieldError>}
              </div>
            ) : (
              <p className="flex h-10 items-center text-sm text-muted-foreground">Closed all day</p>
            )}

            {open && !disabled ? (
              <div className="flex h-10 items-center gap-1 sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={ranges.length >= 3}
                  title="Add another opening, e.g. dinner"
                  onClick={() => {
                    const last = ranges.at(-1)!;
                    const opens = last.closes < '23:00' ? last.closes : '17:00';
                    replaceDay(day, [...ranges, { day, opens, closes: '24:00' }]);
                  }}
                >
                  <Plus /> Add
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Copy ${name}’s hours`}
                      />
                    }
                  >
                    <Copy /> Copy
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Copy {name}’s hours to</DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => copyTo(day, WEEK)}>
                        Every day
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => copyTo(day, WEEKDAYS)}>
                        Weekdays (Mon–Fri)
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => copyTo(day, WEEKEND)}>
                        The weekend
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <span className="hidden sm:block" />
            )}
          </li>
        );
      })}
    </ul>
  );
}
