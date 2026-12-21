/** Prices are integers in the currency's minor unit (cents, pence…). */

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string) {
  let format = formatters.get(currency);
  if (!format) {
    try {
      format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    } catch {
      format = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
    }
    formatters.set(currency, format);
  }
  return format;
}

/** Digits after the decimal point: 2 for USD, 0 for JPY. */
export const minorDigits = (currency: string) =>
  formatter(currency).resolvedOptions().maximumFractionDigits ?? 2;

export const formatMoney = (minor: number, currency: string) =>
  formatter(currency).format(minor / 10 ** minorDigits(currency));

/** "+$1.50" for option price changes; empty for 0. */
export const formatDelta = (minor: number, currency: string) =>
  minor === 0 ? '' : `${minor > 0 ? '+' : '−'}${formatMoney(Math.abs(minor), currency)}`;

/** A typed amount ("12", "12.5", "12,50") in minor units, or null when it isn't one. */
export function parseMoney(text: string, currency: string): number | null {
  const cleaned = text
    .trim()
    .replace(/[^\d.,]/g, '')
    .replace(',', '.');
  if (!cleaned || !/^\d*(\.\d*)?$/.test(cleaned)) return null;
  const digits = minorDigits(currency);
  const value = Math.round(Number(cleaned) * 10 ** digits);
  return Number.isFinite(value) ? value : null;
}

/** Minor units as an editable amount, e.g. 1250 → "12.50". */
export const toAmount = (minor: number, currency: string) => {
  const digits = minorDigits(currency);
  return (minor / 10 ** digits).toFixed(digits);
};

/** The currency's symbol on its own, e.g. "$" or "ETB". */
export function currencySymbol(currency: string) {
  return (
    formatter(currency)
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value ?? currency
  );
}

/** Common currencies first; any ISO code works. */
export const CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'ETB',
  'KES',
  'NGN',
  'ZAR',
  'CAD',
  'AUD',
  'INR',
  'AED',
  'JPY',
];
