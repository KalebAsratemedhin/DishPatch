import type { InvoiceSummary, PaymentCard } from '@dishpatch/contracts';

// Billing months are UTC months.
const month = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const day = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export const billingMonth = (periodStart: string) => month.format(new Date(periodStart));
export const billingDay = (at: string) => day.format(new Date(at));

export const cardName = (card: PaymentCard) =>
  `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} •••• ${card.last4}`;

/** What an invoice's badge says. */
export function invoiceBadge(invoice: Pick<InvoiceSummary, 'status' | 'failures'>) {
  if (invoice.status === 'paid') return { label: 'Paid', variant: 'success' as const };
  return invoice.failures > 0
    ? { label: 'Payment failed', variant: 'destructive' as const }
    : { label: 'Open', variant: 'warning' as const };
}
