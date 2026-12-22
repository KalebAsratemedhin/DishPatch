/**
 * One CSV field. Text that a spreadsheet would run as a formula (branches can be named anything)
 * is made plain text with a leading apostrophe.
 */
function field(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** With a byte order mark, so Excel reads it as UTF-8. */
export const toCsv = (header: string[], rows: (string | number | null)[][]) =>
  `\uFEFF${[header, ...rows].map((row) => row.map(field).join(',')).join('\r\n')}\r\n`;

/** An amount in whole units, e.g. 12.5 for 1250 pence. */
export function inUnits(minor: number, currency: string): number {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits!;
  return Number((minor / 10 ** digits).toFixed(digits));
}
