'use client';

import type { CustomerOrder, OrderStatus } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage, errorStatus } from '@dishpatch/ui/lib/api-error';
import { formatDelta, formatMoney } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { ArrowLeft, Check, CreditCard, MapPin, Navigation, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { customerStatus, isActive, placedAt, statusTone } from '@/lib/orders';
import { useMyOrderQuery } from '@/store';
import { ReviewPanel } from './review-form';

/** The steps an order goes through, as the customer follows them. */
function stepsFor(order: CustomerOrder): { status: OrderStatus; label: string }[] {
  return order.fulfillment === 'pickup'
    ? [
        { status: 'received', label: 'Sent to the restaurant' },
        { status: 'accepted', label: 'Accepted' },
        { status: 'preparing', label: 'Being prepared' },
        { status: 'ready_for_pickup', label: 'Ready to collect' },
        { status: 'picked_up', label: 'Collected' },
      ]
    : [
        { status: 'received', label: 'Sent to the restaurant' },
        { status: 'accepted', label: 'Accepted' },
        { status: 'preparing', label: 'Being prepared' },
        { status: 'ready_for_pickup', label: 'Waiting for the courier' },
        { status: 'picked_up', label: 'On its way' },
        { status: 'delivered', label: 'Delivered' },
      ];
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** One order, refreshed while it is still on its way. */
export function OrderStatusPage({
  orderId,
  trackingBase,
}: {
  orderId: string;
  /** Where live tracking pages are: `<trackingBase>/<token>`. */
  trackingBase: string;
}) {
  const first = useMyOrderQuery(orderId);
  const live = first.data ? isActive(first.data) : false;
  const order = useMyOrderQuery(orderId, { pollingInterval: live ? 15_000 : 0 }).data;

  // "Rate your order" links here with #review: scroll once the order has loaded.
  const loaded = Boolean(order);
  useEffect(() => {
    if (loaded && window.location.hash === '#review') {
      document.getElementById('review')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [loaded]);

  if (first.isLoading) return <FullPageSpinner label="Loading your order" />;
  if (!order) {
    return (
      <FullPageMessage
        title={
          errorStatus(first.error) === 404 ? 'We couldn’t find this order' : 'Something went wrong'
        }
        description={errorStatus(first.error) === 404 ? undefined : errorMessage(first.error)}
        action={
          <Link href="/account" className={buttonVariants()}>
            Your orders
          </Link>
        }
      />
    );
  }

  const reached = new Map(order.timeline.map((t) => [t.status, t.at]));
  const stopped = order.timeline.find((t) =>
    ['rejected', 'cancelled', 'failed'].includes(t.status),
  );
  const steps = stepsFor(order);

  return (
    <div className="grid max-w-3xl gap-8">
      <Link
        href="/account"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Your orders
      </Link>
      <header className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          {order.restaurantName}
          {order.branchName && ` · ${order.branchName}`} · #{order.number}
        </p>
        <h1 className="font-heading text-3xl font-semibold">{customerStatus(order)}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant={statusTone(order)}>
            {order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery'}
          </Badge>
          Placed {placedAt(order.createdAt)}
          {order.readyAt && isActive(order) && ` · ready around ${time(order.readyAt)}`}
        </p>
        {order.trackingToken && (
          <a
            href={`${trackingBase}/${order.trackingToken}`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ className: 'mt-2 justify-self-start' })}
          >
            <Navigation /> Follow it on the map
          </a>
        )}
      </header>

      {order.paymentToken ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-saffron/50 bg-saffron/10 px-4 py-3">
          <p>The restaurant gets your order once it’s paid.</p>
          <Link href={`/pay/${order.paymentToken}?cancelled=1`} className={buttonVariants()}>
            <CreditCard /> Pay now
          </Link>
        </div>
      ) : stopped ? (
        <div className="grid gap-1 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
          <p>
            {customerStatus(order)}
            {stopped.reason ? `: ${stopped.reason}` : '.'}
          </p>
          {order.paymentStatus === 'refunding' && (
            <p className="text-sm text-muted-foreground">Your payment is being refunded.</p>
          )}
          {order.paymentStatus === 'refunded' && (
            <p className="text-sm text-muted-foreground">
              Your payment was refunded. It can take a few days to show on your card.
            </p>
          )}
        </div>
      ) : (
        <ol className="grid gap-0 rounded-[1.5rem] border bg-card p-6">
          {steps.map((step, i) => {
            const at = reached.get(step.status);
            const done = Boolean(at);
            return (
              <li key={step.status} className="relative flex gap-4 pb-6 last:pb-0">
                {i < steps.length - 1 && (
                  <span
                    aria-hidden
                    className={cn(
                      'absolute top-7 left-[13px] h-[calc(100%-1.75rem)] w-0.5',
                      done ? 'bg-primary' : 'bg-border',
                    )}
                  />
                )}
                <span
                  className={cn(
                    'relative flex size-7 shrink-0 items-center justify-center rounded-full border-2',
                    done ? 'border-primary bg-primary text-primary-foreground' : 'bg-card',
                  )}
                >
                  {done && <Check className="size-4" />}
                </span>
                <span className="grid gap-0.5 pt-0.5">
                  <span className={cn('font-medium', !done && 'text-muted-foreground')}>
                    {step.label}
                  </span>
                  {at && <span className="text-sm text-muted-foreground">{time(at)}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <ReviewPanel order={order} />

      <section className="grid gap-3">
        <h2 className="font-heading text-xl font-semibold">What you ordered</h2>
        <ul className="divide-y rounded-2xl border bg-card">
          {order.items.map((item, i) => (
            <li key={i} className="flex gap-3 px-4 py-3">
              <span className="w-7 font-semibold tabular-nums">{item.quantity}×</span>
              <span className="grid flex-1 gap-0.5">
                <span className="font-medium">{item.name}</span>
                {item.options.map((o) => (
                  <span key={o.id} className="text-sm text-muted-foreground">
                    {o.name} {formatDelta(o.priceDeltaMinor, order.currency)}
                  </span>
                ))}
              </span>
              <span className="tabular-nums">
                {formatMoney(item.lineTotalMinor, order.currency)}
              </span>
            </li>
          ))}
          {order.deliveryFeeMinor > 0 && (
            <li className="flex justify-between px-4 py-3">
              <span>Delivery</span>
              <span className="tabular-nums">
                {formatMoney(order.deliveryFeeMinor, order.currency)}
              </span>
            </li>
          )}
          <li className="flex justify-between px-4 py-3 font-semibold">
            <span>Total{order.paymentStatus === 'paid' && ' (paid)'}</span>
            <span className="tabular-nums">{formatMoney(order.totalMinor, order.currency)}</span>
          </li>
        </ul>
        {order.deliveryAddress && (
          <p className="flex gap-2 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" />
            {[order.deliveryAddress.line1, order.deliveryAddress.line2, order.deliveryAddress.city]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
      </section>

      <Link
        href={`/${order.branchId}`}
        className={buttonVariants({ variant: 'outline', className: 'justify-self-start' })}
      >
        <RotateCcw /> Order from here again
      </Link>
    </div>
  );
}
