/** Times are stored as 24-hour "HH:MM" ("24:00" is midnight at the end of a day). */

const pad = (n: number) => String(n).padStart(2, '0');

export type Period = 'AM' | 'PM';

/** "HH:MM" → its 12-hour parts. "24:00" is 12:00 AM. */
export function to12h(time: string): { hour: number; minute: number; period: Period } {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return { hour: h % 12 === 0 ? 12 : h % 12, minute: m, period: h % 24 < 12 ? 'AM' : 'PM' };
}

/**
 * 12-hour parts → "HH:MM". With `endOfDay`, 12:00 AM is "24:00" (midnight at the end of the
 * day), as closing times need.
 */
export function from12h(hour: number, minute: number, period: Period, endOfDay = false): string {
  const h = (hour % 12) + (period === 'PM' ? 12 : 0);
  if (endOfDay && h === 0 && minute === 0) return '24:00';
  return `${pad(h)}:${pad(minute)}`;
}

/** e.g. "10:30 PM", or "10 PM" with `short` for whole hours. */
export function formatTime(time: string, { short = false } = {}): string {
  const { hour, minute, period } = to12h(time);
  return short && minute === 0 ? `${hour} ${period}` : `${hour}:${pad(minute)} ${period}`;
}
