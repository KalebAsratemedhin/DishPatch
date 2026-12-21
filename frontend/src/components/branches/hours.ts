import type { ServiceHours } from '@dishpatch/contracts';
import { formatTime } from '@dishpatch/ui/lib/time';

/** e.g. "6 days a week" or "Closed". */
export function summarizeHours(hours: ServiceHours): string {
  const days = new Set(hours.map((h) => h.day)).size;
  if (days === 0) return 'No hours set';
  if (days === 7) return 'Every day';
  return `${days} day${days === 1 ? '' : 's'} a week`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The weekday (0 = Sunday) and "HH:MM" it is now in a time zone. */
function nowIn(timeZone: string, now: Date): { day: number; time: string } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    // Unknown time zone: fall back to the viewer's.
    return nowIn(Intl.DateTimeFormat().resolvedOptions().timeZone, now);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: WEEKDAYS.indexOf(get('weekday')), time: `${get('hour')}:${get('minute')}` };
}

export type BranchStatus =
  | { state: 'open'; label: string }
  | { state: 'closed'; label: string }
  | { state: 'paused'; label: string };

/** Whether a branch is taking orders right now, in its own time zone. */
export function branchStatusNow(
  branch: { active: boolean; serviceHours: ServiceHours; timezone: string },
  now = new Date(),
): BranchStatus {
  if (!branch.active) return { state: 'paused', label: 'Paused' };
  const { day, time } = nowIn(branch.timezone, now);
  const today = branch.serviceHours
    .filter((h) => h.day === day)
    .sort((a, b) => a.opens.localeCompare(b.opens));
  const current = today.find((h) => h.opens <= time && time < h.closes);
  if (current)
    return { state: 'open', label: `Open · until ${formatTime(current.closes, { short: true })}` };
  const next = today.find((h) => h.opens > time);
  if (next)
    return { state: 'closed', label: `Closed · opens ${formatTime(next.opens, { short: true })}` };
  return { state: 'closed', label: 'Closed today' };
}

/** Today's weekday (0 = Sunday) in a time zone. */
export function weekdayIn(timeZone: string, now = new Date()): number {
  return nowIn(timeZone, now).day;
}

/** Minutes since midnight for "HH:MM" ("24:00" is 1440). */
export const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** e.g. "11h" or "3h 30m". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Total open time across the week, in minutes. Ignores ranges that end before they start. */
export function weeklyMinutes(hours: ServiceHours): number {
  return hours.reduce((sum, r) => sum + Math.max(0, toMinutes(r.closes) - toMinutes(r.opens)), 0);
}
