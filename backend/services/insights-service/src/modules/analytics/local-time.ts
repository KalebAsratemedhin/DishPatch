const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timezone: string): Intl.DateTimeFormat {
  let format = formats.get(timezone);
  if (!format) {
    const options = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    } as const;
    try {
      format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: timezone });
    } catch {
      format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
    }
    formats.set(timezone, format);
  }
  return format;
}

/** The date (as midnight UTC, how Postgres dates travel) and hour on a clock in `timezone`. */
export function localTime(at: Date, timezone: string): { date: Date; hour: number } {
  const parts = Object.fromEntries(
    formatFor(timezone)
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  );
  return { date: new Date(Date.UTC(parts.year!, parts.month! - 1, parts.day)), hour: parts.hour! };
}
