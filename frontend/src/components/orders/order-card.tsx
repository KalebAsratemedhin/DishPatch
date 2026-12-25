'use client';

import type { Order } from '@dishpatch/contracts';
import { Bike, MessageSquareText, ShoppingBag, Timer } from 'lucide-react';
import { Badge } from '@dishpatch/ui/components/badge';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { ago, channelLabel, clockTime, itemsSummary, PAYMENT_LABELS } from '@/lib/orders';
import { cn } from '@dishpatch/ui/lib/utils';
import type { BoardArgs } from '@/store/api/orders-api';
import { CourierLine } from './courier-line';
import { OrderActions } from './order-actions';

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A ticket on the board. New orders stand out until someone accepts them. */
export function OrderCard({
  order,
  now,
  board,
  fresh,
  branchName,
  onOpen,
}: {
  order: Order;
  now: number;
  board: BoardArgs;
  /** Arrived in the last moments: shown with an entrance highlight. */
  fresh?: boolean;
  /** Shown when the board covers several branches. */
  branchName?: string;
  onOpen: () => void;
}) {
  const isNew = order.status === 'received';
  const left = order.acceptBy ? new Date(order.acceptBy).getTime() - now : null;
  const ready = order.readyAt ? new Date(order.readyAt).getTime() : null;
  const late = ready !== null && ['accepted', 'preparing'].includes(order.status) && ready < now;

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label={`Order ${order.number} from ${order.customer.name}`}
      className={cn(
        'grid min-w-0 cursor-pointer gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs transition-[border-color,box-shadow] hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
        isNew && 'border-primary/60 ring-2 ring-primary/15',
        fresh && 'animate-in duration-500 fade-in slide-in-from-top-3',
      )}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-heading text-lg leading-none font-semibold tabular-nums">
          #{order.number}
        </span>
        <Badge size="sm" variant="outline">
          {channelLabel(order.channel)}
        </Badge>
        {order.fulfillment === 'delivery' ? (
          <Bike className="size-4 text-muted-foreground" aria-label="Delivery" />
        ) : (
          <ShoppingBag className="size-4 text-muted-foreground" aria-label="Pickup" />
        )}
        <span className="ml-auto text-xs text-muted-foreground">{ago(order.createdAt, now)}</span>
      </header>

      <div className="grid gap-1">
        <p className="font-medium break-words">
          {order.customer.name}
          {branchName && <span className="font-normal text-muted-foreground"> · {branchName}</span>}
        </p>
        <p className="line-clamp-2 text-sm text-muted-foreground">{itemsSummary(order)}</p>
        {(order.notes || order.items.some((i) => i.notes)) && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
            <MessageSquareText className="size-3.5" /> Has notes
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
        <span className="flex items-center gap-2 font-semibold tabular-nums">
          {formatMoney(order.totalMinor, order.currency)}
          {PAYMENT_LABELS[order.paymentStatus] && (
            <Badge size="sm" variant={order.paymentStatus === 'paid' ? 'success' : 'neutral'}>
              {PAYMENT_LABELS[order.paymentStatus]}
            </Badge>
          )}
        </span>
        {isNew && left !== null && (
          <span
            className={cn(
              'inline-flex items-center gap-1 text-xs tabular-nums',
              left < 60_000 ? 'font-semibold text-destructive' : 'text-muted-foreground',
            )}
          >
            <Timer className="size-3.5" /> Auto-reject in {mmss(left)}
          </span>
        )}
        {ready !== null && ['accepted', 'preparing'].includes(order.status) && (
          <span
            className={cn(
              'text-xs',
              late ? 'font-semibold text-destructive' : 'text-muted-foreground',
            )}
          >
            {late ? 'Late · was due ' : 'Ready by '}
            {clockTime(order.readyAt!)}
          </span>
        )}
      </div>

      <CourierLine order={order} />

      <OrderActions order={order} board={board} stretch />
    </article>
  );
}
