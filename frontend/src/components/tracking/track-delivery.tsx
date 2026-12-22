'use client';

import type { DeliveryStatus, DeliveryTracking } from '@dishpatch/contracts';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { cn } from '@dishpatch/ui/lib/utils';
import { Check, Phone, WifiOff } from 'lucide-react';
import { useNow } from '@/components/orders/use-now';
import { useDeliveryTracking } from '@/hooks/use-delivery-tracking';
import { clockTime } from '@/lib/orders';
import { VEHICLE_LABELS } from '@/lib/workforce';
import { TrackingMap } from './tracking-map';

const STEPS: { status: DeliveryStatus; label: string }[] = [
  { status: 'pending_assignment', label: 'Accepted by the restaurant' },
  { status: 'assigned', label: 'Courier assigned' },
  { status: 'picked_up', label: 'Picked up from the restaurant' },
  { status: 'courier_at_dropoff', label: 'Courier has arrived' },
  { status: 'delivered', label: 'Delivered' },
];

function headline(view: DeliveryTracking): { title: string; detail: string | null } {
  const courier = view.courier?.name ?? 'Your courier';
  switch (view.status) {
    case 'pending_assignment':
      return {
        title: 'Your order is being prepared',
        detail: `Expected to be ready around ${clockTime(view.readyAt)}.`,
      };
    case 'assigned':
      return {
        title: 'Your order is being prepared',
        detail: `${courier} is heading to the restaurant to collect it.`,
      };
    case 'courier_at_pickup':
      return { title: 'Your order is being picked up', detail: `${courier} is at the restaurant.` };
    case 'picked_up':
      return { title: 'Your order is on the way', detail: `${courier} is bringing it to you.` };
    case 'courier_at_dropoff':
      return { title: 'Your order is here', detail: `${courier} is at your door.` };
    case 'delivered':
      return { title: 'Delivered', detail: 'Enjoy your meal!' };
    case 'failed':
      return {
        title: 'We couldn’t deliver your order',
        detail: 'Call the restaurant to sort it out.',
      };
    case 'cancelled':
      return view.selfDelivery
        ? {
            title: `${view.restaurant.name} is delivering your order`,
            detail: 'Their own driver is bringing it, so there is no live map.',
          }
        : { title: 'This order was cancelled', detail: null };
  }
}

/** The customer's tracking page: where the order is, when it arrives, and who to call. */
export function TrackDelivery({ token }: { token: string }) {
  const tracking = useDeliveryTracking(token);
  const now = useNow(15_000);

  if (tracking.status === 'loading') return <FullPageSpinner label="Finding your delivery" />;
  if (tracking.status === 'gone') {
    return (
      <FullPageMessage
        title="Nothing to track here"
        description={`${tracking.message}. Links work for a day after the order.`}
      />
    );
  }

  const { view, live } = tracking;
  const { title, detail } = headline(view);
  const ended = ['delivered', 'failed', 'cancelled'].includes(view.status);
  const arriving = !ended && view.status !== 'courier_at_dropoff' ? view.dropoffEtaAt : null;
  const minutes = arriving
    ? Math.max(1, Math.round((new Date(arriving).getTime() - now) / 60_000))
    : null;
  const quiet = view.position
    ? Math.floor((now - new Date(view.position.at).getTime()) / 60_000)
    : 0;

  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          {view.restaurant.name} · order #{view.orderNumber}
        </p>
        <h1 className="text-3xl font-semibold text-balance" aria-live="polite">
          {title}
        </h1>
        {detail && <p className="text-muted-foreground">{detail}</p>}
        {!live && !ended && (
          <p className="flex items-center gap-2 text-sm text-warning" role="status">
            <WifiOff className="size-4" /> Connection lost. Reconnecting…
          </p>
        )}
      </header>

      {arriving && (
        <p className="flex items-baseline justify-between gap-4 rounded-2xl bg-primary px-5 py-4 text-primary-foreground">
          <span>Arriving around {clockTime(arriving)}</span>
          <strong className="font-heading text-2xl tabular-nums">{minutes} min</strong>
        </p>
      )}

      {!ended && (
        <div className="grid gap-2">
          <TrackingMap view={view} className="h-80 sm:h-96" />
          {view.courier && (
            <p className="text-sm text-muted-foreground">
              {view.courier.name} · {VEHICLE_LABELS[view.courier.vehicle]}
              {!view.position
                ? ' · location not available right now'
                : quiet >= 1
                  ? ` · last seen ${quiet} min ago`
                  : ''}
            </p>
          )}
        </div>
      )}

      {!(ended && view.status !== 'delivered') && <Timeline view={view} />}

      {view.restaurant.phone && (
        <a
          href={`tel:${view.restaurant.phone}`}
          className={buttonVariants({ variant: 'outline', className: 'justify-self-start' })}
        >
          <Phone /> Call {view.restaurant.name}
        </a>
      )}
    </div>
  );
}

function Timeline({ view }: { view: DeliveryTracking }) {
  const reached = new Map(view.timeline.map((t) => [t.status, t.at]));
  const last = STEPS.reduce((max, step, i) => (reached.has(step.status) ? i : max), 0);
  return (
    <ol className="rounded-2xl border bg-card p-5">
      {STEPS.map((step, i) => {
        const done = i <= last;
        const at = reached.get(step.status);
        return (
          <li key={step.status} className="relative flex gap-3 pb-5 last:pb-0">
            {i < STEPS.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-6 left-[11px] h-[calc(100%-1.5rem)] w-0.5',
                  i < last ? 'bg-primary' : 'bg-border',
                )}
              />
            )}
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                done && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {done && <Check className="size-3.5" />}
            </span>
            <span className={cn('flex-1', done ? 'font-medium' : 'text-muted-foreground')}>
              {step.label}
              {!done && <span className="sr-only"> (not yet)</span>}
            </span>
            {at && (
              <span className="text-sm text-muted-foreground tabular-nums">{clockTime(at)}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
