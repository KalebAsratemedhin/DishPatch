'use client';

import type { OrderDetail } from '@dishpatch/contracts';
import {
  Bike,
  Clock,
  Mail,
  MapPin,
  MessageSquareText,
  Minus,
  Phone,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { Sheet } from '@dishpatch/ui/components/sheet';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatDelta, formatMoney } from '@dishpatch/ui/lib/money';
import {
  channelLabel,
  clockTime,
  PAYMENT_LABELS,
  statusLabel,
  STATUS_LABELS,
  STATUS_TONE,
} from '@/lib/orders';
import { cn } from '@dishpatch/ui/lib/utils';
import { MessageList } from '@/components/notifications/message-list';
import { useCustomerMessagesQuery } from '@/store/api/notifications-api';
import { useGetOrderQuery, useSetPrepTimeMutation, type BoardArgs } from '@/store/api/orders-api';
import { CourierLine } from './courier-line';
import { OrderActions } from './order-actions';
import { OrderTracking } from './order-tracking';

/** Everything about one order, with its actions and the full timeline. */
export function OrderDrawer({
  orderId,
  board,
  onClose,
}: {
  orderId: string | null;
  board?: BoardArgs;
  onClose: () => void;
}) {
  const query = useGetOrderQuery(orderId ?? '', { skip: !orderId });
  const order = query.data?.id === orderId ? query.data : undefined;

  return (
    <Sheet
      open={orderId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={order ? `#${order.number} · ${order.customer.name}` : 'Order'}
      description={
        order &&
        `${channelLabel(order.channel)} · ${order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'} · placed ${new Date(order.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
      }
      actions={order && <Badge variant={STATUS_TONE[order.status]}>{statusLabel(order)}</Badge>}
      footer={order && <OrderActions order={order} board={board} size="default" />}
    >
      {!order ? (
        query.isError ? (
          <p className="text-destructive">{errorMessage(query.error)}</p>
        ) : (
          <div className="grid gap-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        )
      ) : (
        <Details order={order} />
      )}
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Details({ order }: { order: OrderDetail }) {
  const [setPrepTime, prep] = useSetPrepTimeMutation();
  const canAdjust = ['received', 'accepted', 'preparing'].includes(order.status);
  const adjust = (by: number) =>
    setPrepTime({ id: order.id, minutes: Math.max(1, order.prepTimeMinutes + by) })
      .unwrap()
      .catch((e: unknown) => toast.error(errorMessage(e)));

  return (
    <div className="grid gap-7">
      <Section title="Items">
        <ul className="divide-y rounded-2xl border">
          {order.items.map((item, i) => (
            <li key={i} className="flex gap-3 px-4 py-3">
              <span className="w-6 font-semibold tabular-nums">{item.quantity}×</span>
              <span className="grid flex-1 gap-0.5">
                <span className="font-medium">{item.name}</span>
                {item.options.map((o) => (
                  <span key={o.id} className="text-muted-foreground">
                    {o.groupName}: {o.name} {formatDelta(o.priceDeltaMinor, order.currency)}
                  </span>
                ))}
                {item.notes && <span className="font-medium text-warning">“{item.notes}”</span>}
              </span>
              <span className="tabular-nums">
                {formatMoney(item.lineTotalMinor, order.currency)}
              </span>
            </li>
          ))}
          {order.deliveryFeeMinor > 0 && (
            <li className="flex justify-between gap-3 px-4 py-3">
              <span>
                Delivery
                <span className="block text-muted-foreground">Goes to Dishpatch</span>
              </span>
              <span className="tabular-nums">
                {formatMoney(order.deliveryFeeMinor, order.currency)}
              </span>
            </li>
          )}
          <li className="flex justify-between px-4 py-3 font-semibold">
            <span className="flex items-center gap-2">
              Total
              {PAYMENT_LABELS[order.paymentStatus] && (
                <Badge size="sm" variant={order.paymentStatus === 'paid' ? 'success' : 'neutral'}>
                  {PAYMENT_LABELS[order.paymentStatus]}
                </Badge>
              )}
            </span>
            <span className="tabular-nums">{formatMoney(order.totalMinor, order.currency)}</span>
          </li>
        </ul>
        {order.notes && (
          <p className="flex gap-2 rounded-xl bg-warning/10 px-3.5 py-2.5 text-foreground">
            <MessageSquareText className="mt-0.5 size-4 shrink-0 text-warning" />
            {order.notes}
          </p>
        )}
      </Section>

      <Section title="Kitchen">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3">
          <span className="flex items-center gap-2">
            <Clock className="size-4 text-muted-foreground" />
            Prep time <strong className="tabular-nums">{order.prepTimeMinutes} min</strong>
            {order.readyAt && (
              <span className="text-muted-foreground">
                · {order.status === 'ready_for_pickup' ? 'ready at' : 'ready by'}{' '}
                {clockTime(order.readyAt)}
              </span>
            )}
          </span>
          {canAdjust && (
            <span className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="5 minutes less"
                disabled={prep.isLoading || order.prepTimeMinutes <= 5}
                onClick={() => adjust(-5)}
              >
                <Minus />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="5 minutes more"
                disabled={prep.isLoading}
                onClick={() => adjust(5)}
              >
                <Plus />
              </Button>
            </span>
          )}
        </div>
      </Section>

      <Section title="Customer">
        <div className="grid gap-1.5">
          <p className="font-medium">{order.customer.name}</p>
          {order.customer.phone && (
            <a
              href={`tel:${order.customer.phone}`}
              className="flex items-center gap-2 hover:underline"
            >
              <Phone className="size-4 text-muted-foreground" /> {order.customer.phone}
            </a>
          )}
          {order.customer.email && (
            <a
              href={`mailto:${order.customer.email}`}
              className="flex items-center gap-2 hover:underline"
            >
              <Mail className="size-4 text-muted-foreground" /> {order.customer.email}
            </a>
          )}
          {order.externalRef && (
            <p className="text-muted-foreground">Partner reference {order.externalRef}</p>
          )}
        </div>
      </Section>

      <Section title={order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}>
        {order.delivery && (
          <div className="mb-3">
            <CourierLine order={order} detailed />
          </div>
        )}
        <OrderTracking order={order} />
        {order.deliveryAddress ? (
          <div className="flex gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <p>
                {[order.deliveryAddress.line1, order.deliveryAddress.line2]
                  .filter(Boolean)
                  .join(', ')}
              </p>
              <p className="text-muted-foreground">
                {[
                  order.deliveryAddress.postalCode,
                  order.deliveryAddress.city,
                  order.deliveryAddress.country,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
              {order.deliveryAddress.instructions && (
                <p className="mt-1">“{order.deliveryAddress.instructions}”</p>
              )}
              <a
                className="mt-1 inline-block text-primary hover:underline"
                target="_blank"
                rel="noreferrer"
                href={`https://www.openstreetmap.org/?mlat=${order.deliveryAddress.location.lat}&mlon=${order.deliveryAddress.location.lng}#map=17/${order.deliveryAddress.location.lat}/${order.deliveryAddress.location.lng}`}
              >
                Open map
              </a>
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-2">
            {order.fulfillment === 'delivery' ? (
              <Bike className="size-4" />
            ) : (
              <ShoppingBag className="size-4" />
            )}
            The customer collects it from the branch.
          </p>
        )}
      </Section>

      {order.customer.email && <CustomerEmails order={order} />}

      <Section title="Timeline">
        <ol className="grid gap-0">
          {order.history.map((entry, i) => (
            <li key={entry.id} className="relative flex gap-3 pb-4 last:pb-0">
              {i < order.history.length - 1 && (
                <span className="absolute top-3 left-[5px] h-full w-px bg-border" aria-hidden />
              )}
              <span
                className={cn(
                  'relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-card',
                  i === order.history.length - 1 ? 'bg-primary' : 'bg-muted-foreground/40',
                )}
              />
              <div className="grid flex-1 gap-0.5">
                <p className="font-medium">
                  {entry.from === entry.to
                    ? (entry.note ?? 'Updated')
                    : entry.from === null
                      ? 'Order placed'
                      : STATUS_LABELS[entry.to]}
                </p>
                {entry.note && entry.from !== entry.to && (
                  <p className="text-muted-foreground">{entry.note}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {clockTime(entry.at)} · {entry.actor.name ?? entry.actor.kind}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

/** What this customer was told, and whether it reached them. */
function CustomerEmails({ order }: { order: OrderDetail }) {
  const { data } = useCustomerMessagesQuery(
    { organizationId: order.organizationId, orderId: order.id },
    { pollingInterval: 15_000 },
  );
  if (!data?.length) return null;
  return (
    <Section title="Emails to the customer">
      <MessageList messages={data} />
    </Section>
  );
}
