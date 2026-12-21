import type { ServiceHours } from '@dishpatch/contracts';

/** A moment as a branch sees it: weekday (0 = Sunday) and "HH:MM". */
export interface LocalTime {
  day: number;
  time: string;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(at: Date, timezone: string) {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, format);
  }
  const parts: Record<string, string> = {};
  for (const part of format.formatToParts(at)) parts[part.type] = part.value;
  return {
    weekday: WEEKDAYS[parts.weekday ?? 'Sun'] ?? 0,
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

export function localTime(at: Date, timezone: string): LocalTime {
  const p = partsIn(at, timezone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { day: p.weekday, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

/** Whether a local moment falls in one of the ranges ("24:00" closes at the end of the day). */
export const isWithin = (hours: ServiceHours, at: LocalTime) =>
  hours.some((range) => range.day === at.day && range.opens <= at.time && at.time < range.closes);

/** The zone's offset from UTC at an instant, in milliseconds. */
function offsetAt(instant: number, timezone: string): number {
  const p = partsIn(new Date(instant), timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The next local midnight after `at` (the end of the branch's day). */
export function endOfLocalDay(at: Date, timezone: string): Date {
  const p = partsIn(at, timezone);
  const midnight = Date.UTC(p.year, p.month - 1, p.day + 1);
  // Two passes settle the offset when a DST change falls between now and midnight.
  let instant = midnight - offsetAt(midnight, timezone);
  instant = midnight - offsetAt(instant, timezone);
  return new Date(instant);
}
