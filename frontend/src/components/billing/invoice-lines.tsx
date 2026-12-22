import type { InvoiceLine } from '@dishpatch/contracts';
import { formatMoney } from '@dishpatch/ui/lib/money';

/** What an invoice is made of, with the total. */
export function InvoiceLines({
  lines,
  currency,
  totalMinor,
}: {
  lines: InvoiceLine[];
  currency: string;
  totalMinor?: number;
}) {
  return (
    <dl className="grid gap-2.5 text-sm">
      {lines.map((line, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4">
          <dt>
            {line.description}
            {(line.quantity !== 1 || line.kind !== 'subscription') && (
              <span className="text-muted-foreground tabular-nums">
                {' '}
                · {line.quantity} × {formatMoney(line.unitMinor, currency)}
              </span>
            )}
          </dt>
          <dd className="shrink-0 tabular-nums">{formatMoney(line.amountMinor, currency)}</dd>
        </div>
      ))}
      {totalMinor !== undefined && (
        <div className="flex items-baseline justify-between gap-4 border-t pt-2.5 text-base font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMoney(totalMinor, currency)}</dd>
        </div>
      )}
    </dl>
  );
}
