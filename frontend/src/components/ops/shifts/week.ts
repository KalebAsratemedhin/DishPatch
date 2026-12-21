/** Calendar dates (YYYY-MM-DD) and weeks, in a zone's time zone. */

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (date: string) => new Date(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number) => {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toDate(d);
};

/** Today's date in a time zone. */
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** The local date an instant falls on, in a time zone. */
export const localDate = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));

/** The local time (HH:mm, 24h) an instant falls on, in a time zone. */
export const localTime = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));

/** The Monday on or before a date. */
export const mondayOf = (date: string) => addDays(date, -((parse(date).getUTCDay() + 6) % 7));

export const weekDates = (monday: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(monday, i));

export const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  parse(date).toLocaleDateString(undefined, { timeZone: 'UTC', ...options });

/** A generous UTC window around the week, for the query; shifts are then grouped by local date. */
export const weekWindow = (monday: string) => ({
  from: `${addDays(monday, -1)}T00:00:00Z`,
  to: `${addDays(monday, 8)}T00:00:00Z`,
});
