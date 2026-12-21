'use client';

import { ACTIVE_DELIVERY_STATUSES, type Order } from '@dishpatch/contracts';
import { cn } from '@dishpatch/ui/lib/utils';
import { AlertTriangle, Bike, Loader2, Phone } from 'lucide-react';
import { clockTime } from '@/lib/orders';

const VEHICLE: Record<string, string> = {
  bicycle: 'bike',
  e_bike: 'e-bike',
  scooter: 'scooter',
  motorbike: 'motorbike',
  car: 'car',
};

/** A Dishpatch courier has the delivery: the kitchen doesn't move it on by hand. */
export const courierHasIt = (order: Order) =>
  order.fulfillment === 'delivery' &&
  order.delivery !== null &&
  (ACTIVE_DELIVERY_STATUSES as readonly string[]).includes(order.delivery.status);

/** Who's coming for a delivery order, and when (from dispatch). */
export function CourierLine({ order, detailed }: { order: Order; detailed?: boolean }) {
  const d = order.delivery;
  if (order.fulfillment !== 'delivery' || !d) return null;
  if (d.status === 'cancelled' || d.status === 'delivered' || d.status === 'failed') return null;

  if (!d.courier) {
    return d.unassignable ? (
      <p className="flex items-start gap-1.5 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs font-medium text-destructive">
        <AlertTriangle className="mt-px size-3.5 shrink-0" />
        No courier found yet. Dishpatch is still trying; you can also deliver it yourself.
      </p>
    ) : (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Finding a courier…
      </p>
    );
  }

  const where =
    d.status === 'courier_at_pickup'
      ? 'at the restaurant now'
      : d.status === 'assigned'
        ? d.pickupEtaAt
          ? `arriving ~${clockTime(d.pickupEtaAt)}`
          : 'on the way'
        : d.dropoffEtaAt
          ? `delivering, due ~${clockTime(d.dropoffEtaAt)}`
          : 'delivering';
  return (
    <div className={cn('grid gap-1 text-xs', detailed && 'text-sm')}>
      <p
        className={cn(
          'flex flex-wrap items-center gap-1.5',
          d.status === 'courier_at_pickup' ? 'font-semibold text-success' : 'text-muted-foreground',
        )}
      >
        <Bike className="size-3.5 shrink-0" />
        <span className="font-medium text-foreground">{d.courier.name}</span>
        <span>
          ({VEHICLE[d.courier.vehicle] ?? d.courier.vehicle}) · {where}
        </span>
      </p>
      {detailed && d.courier.phone && (
        <a
          href={`tel:${d.courier.phone}`}
          className="inline-flex items-center gap-1.5 text-primary hover:underline"
        >
          <Phone className="size-3.5" /> {d.courier.phone}
        </a>
      )}
    </div>
  );
}
