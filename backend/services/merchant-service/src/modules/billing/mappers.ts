import type {
  BilledDelivery,
  InvoiceDetail,
  InvoiceLineKind,
  InvoiceSummary,
  PaymentCard,
} from '@dishpatch/contracts';
import type {
  Invoice,
  InvoiceLine,
  Payment,
  Subscription,
  UsageRecord,
} from '../../generated/prisma/client.js';

export const invoiceNumber = (number: number) => `DP-${String(number).padStart(6, '0')}`;

type CardFields = Pick<
  Subscription,
  'paymentMethodId' | 'cardBrand' | 'cardLast4' | 'cardExpMonth' | 'cardExpYear'
>;

export const toCard = (s: CardFields): PaymentCard | null =>
  s.paymentMethodId && s.cardBrand && s.cardLast4
    ? {
        brand: s.cardBrand,
        last4: s.cardLast4,
        expMonth: s.cardExpMonth ?? 0,
        expYear: s.cardExpYear ?? 0,
      }
    : null;

/** "Visa •••• 4242" */
export function cardLabel(s: CardFields): string | null {
  const card = toCard(s);
  return card && `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} •••• ${card.last4}`;
}

export const toInvoiceSummary = (invoice: Invoice): InvoiceSummary => ({
  id: invoice.id,
  number: invoiceNumber(invoice.number),
  status: invoice.status,
  periodStart: invoice.periodStart.toISOString(),
  periodEnd: invoice.periodEnd.toISOString(),
  issuedAt: invoice.issuedAt.toISOString(),
  paidAt: invoice.paidAt?.toISOString() ?? null,
  totalMinor: invoice.totalMinor,
  currency: invoice.currency,
  failures: invoice.failures,
  nextAttemptAt: invoice.nextAttemptAt?.toISOString() ?? null,
});

const toBilledDelivery = (u: UsageRecord): BilledDelivery => ({
  deliveryId: u.deliveryId,
  orderId: u.orderId,
  branchId: u.branchId,
  completedAt: u.completedAt.toISOString(),
  distanceKm: u.distanceKm,
  surchargeMinor: u.distanceSurchargeMinor + u.zoneSurchargeMinor,
});

export const toInvoiceDetail = (
  invoice: Invoice & { lines: InvoiceLine[]; usage: UsageRecord[]; payments: Payment[] },
): InvoiceDetail => ({
  ...toInvoiceSummary(invoice),
  billedTo: invoice.billedTo,
  lines: invoice.lines.map(({ kind, description, quantity, unitMinor, amountMinor }) => ({
    kind: kind as InvoiceLineKind,
    description,
    quantity,
    unitMinor,
    amountMinor,
  })),
  deliveries: invoice.usage.map(toBilledDelivery),
  payments: invoice.payments.map((p) => ({
    status: p.status,
    card: p.card,
    error: p.error,
    at: p.createdAt.toISOString(),
  })),
});
