import type { ModifierGroup, ServiceHours } from '@dishpatch/contracts';
import { formatTime } from '../lib/time';

/** "Pick 1", "Pick up to 3", "Pick 1–2", "Optional". */
export function selectionRule(group: Pick<ModifierGroup, 'minSelect' | 'maxSelect'>) {
  const { minSelect: min, maxSelect: max } = group;
  if (min === max) return `Pick ${min}`;
  if (min === 0) return max === 1 ? 'Optional, pick 1' : `Optional, up to ${max}`;
  return `Pick ${min}–${max}`;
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
