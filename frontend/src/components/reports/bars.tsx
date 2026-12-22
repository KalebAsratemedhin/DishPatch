import { DELIVERY_TIME_BOUNDS } from '@dishpatch/contracts';
import { count, percent } from '@/lib/reports';

/** Amounts by name, longest bar first, each with its number. */
export function BarList({ rows }: { rows: { name: string; value: number }[] }) {
  if (rows.length === 0) return <p className="text-muted-foreground">No orders in these days.</p>;
  const highest = Math.max(...rows.map((row) => row.value));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ul className="grid gap-3">
      {rows.map(({ name, value }) => (
        <li key={name} className="grid gap-1 text-sm" title={`${percent(value / total)} of orders`}>
          <span className="flex justify-between gap-4">
            <span className="truncate">{name}</span>
            <span className="tabular-nums">{count(value)}</span>
          </span>
          <span
            aria-hidden
            className="h-2.5 min-w-0.5 rounded-r-[4px] bg-chart-1"
            style={{ width: `${(value / highest) * 100}%` }}
          />
        </li>
      ))}
    </ul>
  );
}

const LABELS = [
  `Under ${DELIVERY_TIME_BOUNDS[0]}`,
  ...DELIVERY_TIME_BOUNDS.slice(1).map((to, i) => `${DELIVERY_TIME_BOUNDS[i]}–${to}`),
  `${DELIVERY_TIME_BOUNDS.at(-1)}+`,
];

/** How many deliveries took how many minutes. */
export function DeliveryTimes({ buckets }: { buckets: number[] }) {
  const total = buckets.reduce((a, b) => a + b, 0);
  if (total === 0) return <p className="text-muted-foreground">No deliveries in these days.</p>;
  const highest = Math.max(...buckets);
  return (
    <figure>
      <ol className="flex h-44 items-end border-b">
        {buckets.map((n, i) => (
          <li
            key={LABELS[i]}
            className="group flex h-full flex-1 flex-col items-center justify-end gap-1 text-sm"
            title={`${LABELS[i]} minutes: ${count(n)} (${percent(n / total)})`}
          >
            <span className="sr-only">{LABELS[i]} minutes:</span>
            <span className="tabular-nums">{count(n)}</span>
            <span
              aria-hidden
              className="w-6 rounded-t-[4px] bg-chart-1 group-hover:opacity-80"
              style={{ height: `${(n / highest) * 80}%` }}
            />
          </li>
        ))}
      </ol>
      <div aria-hidden className="mt-1.5 flex text-xs text-muted-foreground">
        {LABELS.map((label) => (
          <span key={label} className="flex-1 text-center">
            {label}
          </span>
        ))}
      </div>
      <figcaption className="mt-1 text-center text-xs text-muted-foreground">
        Minutes from order to door
      </figcaption>
    </figure>
  );
}
