'use client';

import type { InvoiceDetail, InvoiceSummary } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { Sheet } from '@dishpatch/ui/components/sheet';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dishpatch/ui/components/table';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { Download, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { billingDay, billingMonth, invoiceBadge } from '@/lib/billing';
import {
  useInvoicePdfMutation,
  useInvoiceQuery,
  useInvoicesQuery,
  usePayInvoiceMutation,
} from '@/store/api/billing-api';
import { useListBranchesQuery } from '@/store/api/organization-api';
import { InvoiceLines } from './invoice-lines';

/** Past invoices; opening one shows its lines, deliveries and payments. */
export function Invoices({
  organizationId,
  paymentsEnabled,
}: {
  organizationId: string;
  paymentsEnabled: boolean;
}) {
  const invoices = useInvoicesQuery(organizationId);
  const [open, setOpen] = useState<InvoiceSummary | null>(null);
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">Invoices</h2>
      {invoices.isError ? (
        <p className="text-sm text-muted-foreground">{errorMessage(invoices.error)}</p>
      ) : !invoices.data ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : invoices.data.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="No invoices yet"
          description="You’ll get one after each month with something to pay."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="hidden sm:table-cell">Number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.data.map((invoice) => {
              const badge = invoiceBadge(invoice);
              return (
                <TableRow key={invoice.id}>
                  <TableCell>
                    <button
                      type="button"
                      className="font-medium underline-offset-4 hover:underline"
                      onClick={() => setOpen(invoice)}
                    >
                      {billingMonth(invoice.periodStart)}
                    </button>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {invoice.number}
                  </TableCell>
                  <TableCell>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(invoice.totalMinor, invoice.currency)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {open && (
        <InvoiceSheet
          summary={open}
          organizationId={organizationId}
          paymentsEnabled={paymentsEnabled}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

function InvoiceSheet({
  summary,
  organizationId,
  paymentsEnabled,
  onClose,
}: {
  summary: InvoiceSummary;
  organizationId: string;
  paymentsEnabled: boolean;
  onClose: () => void;
}) {
  const invoice = useInvoiceQuery(summary.id);
  const [pay, paying] = usePayInvoiceMutation();
  const [getPdf, loadingPdf] = useInvoicePdfMutation();
  const [leaving, setLeaving] = useState(false);
  const current = invoice.data ?? summary;
  const badge = invoiceBadge(current);

  const openStripe = () =>
    pay(summary.id)
      .unwrap()
      .then(({ url }) => {
        setLeaving(true);
        window.location.assign(url);
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));

  const download = () =>
    getPdf(summary.id)
      .unwrap()
      .then((url) => {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${summary.number}.pdf`;
        link.click();
        // Not at once: some browsers are still reading it.
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={billingMonth(summary.periodStart)}
      description={`${summary.number} · issued ${billingDay(summary.issuedAt)}`}
      actions={<Badge variant={badge.variant}>{badge.label}</Badge>}
      footer={
        <>
          {current.status === 'open' && paymentsEnabled && (
            <Button onClick={openStripe} disabled={paying.isLoading || leaving}>
              {paying.isLoading || leaving
                ? 'Opening Stripe…'
                : `Pay ${formatMoney(current.totalMinor, current.currency)}`}
            </Button>
          )}
          <Button variant="outline" onClick={download} disabled={loadingPdf.isLoading}>
            <Download /> Download PDF
          </Button>
        </>
      }
    >
      {invoice.data ? (
        <InvoiceBody invoice={invoice.data} organizationId={organizationId} />
      ) : invoice.isError ? (
        <p className="text-muted-foreground">{errorMessage(invoice.error)}</p>
      ) : (
        <Skeleton className="h-40 w-full rounded-2xl" />
      )}
    </Sheet>
  );
}

const PAYMENT_LABELS = { pending: 'In progress', succeeded: 'Paid', failed: 'Failed' } as const;

function InvoiceBody({
  invoice,
  organizationId,
}: {
  invoice: InvoiceDetail;
  organizationId: string;
}) {
  const branches = useListBranchesQuery(organizationId);
  const branchName = (id: string) => branches.data?.find((b) => b.id === id)?.name ?? 'Branch';
  // Only on invoices from when deliveries were billed to restaurants.
  const surcharged = invoice.deliveries.some((d) => d.surchargeMinor > 0);
  return (
    <div className="grid gap-8">
      <InvoiceLines
        lines={invoice.lines}
        currency={invoice.currency}
        totalMinor={invoice.totalMinor}
      />
      {invoice.payments.length > 0 && (
        <section>
          <h3 className="font-semibold">Payments</h3>
          <ul className="mt-2 grid gap-2">
            {invoice.payments.map((payment) => (
              <li key={payment.at} className="flex justify-between gap-4">
                <span>
                  {PAYMENT_LABELS[payment.status]}
                  {payment.card && ` · ${payment.card}`}
                  {payment.error && (
                    <span className="block text-muted-foreground">{payment.error}</span>
                  )}
                </span>
                <span className="shrink-0 text-muted-foreground">{billingDay(payment.at)}</span>
              </li>
            ))}
          </ul>
          {invoice.status === 'open' && invoice.nextAttemptAt && invoice.failures > 0 && (
            <p className="mt-2 text-muted-foreground">
              We’ll try again on {billingDay(invoice.nextAttemptAt)}.
            </p>
          )}
        </section>
      )}
      {invoice.deliveries.length > 0 && (
        <section>
          <h3 className="mb-3 font-semibold">Deliveries ({invoice.deliveries.length})</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Distance</TableHead>
                {surcharged && <TableHead className="text-right">Surcharge</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.deliveries.map((d) => (
                <TableRow key={d.deliveryId}>
                  <TableCell>{billingDay(d.completedAt)}</TableCell>
                  <TableCell>{branchName(d.branchId)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {d.distanceKm.toFixed(1)} km
                  </TableCell>
                  {surcharged && (
                    <TableCell className="text-right tabular-nums">
                      {d.surchargeMinor > 0 ? formatMoney(d.surchargeMinor, invoice.currency) : '–'}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  );
}
