'use client';

import { cn } from '@dishpatch/ui/lib/utils';
import type { Order, OrderStatus } from '@dishpatch/contracts';
import { Check, ChefHat, PackageCheck, Truck, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useTransitionOrderMutation, type BoardArgs } from '@/store/api/orders-api';
import { courierHasIt } from './courier-line';

interface Step {
  to: OrderStatus;
  label: string;
  icon: typeof Check;
}

/** The main next step for an order, as the kitchen sees it. */
export function nextStep(order: Order): Step | null {
  // Once a Dishpatch courier has it, their taps move it on.
  if (courierHasIt(order) && ['ready_for_pickup', 'picked_up'].includes(order.status)) return null;
  switch (order.status) {
    case 'received':
      return { to: 'accepted', label: 'Accept', icon: Check };
    case 'accepted':
      return { to: 'preparing', label: 'Start cooking', icon: ChefHat };
    case 'preparing':
      return { to: 'ready_for_pickup', label: 'Mark ready', icon: PackageCheck };
    case 'ready_for_pickup':
      if (order.fulfillment === 'pickup')
        return { to: 'picked_up', label: 'Collected', icon: Check };
      // Dispatch is still looking: sending it another way takes it off dispatch.
      return order.delivery
        ? { to: 'picked_up', label: 'Sent with our own driver', icon: Truck }
        : { to: 'picked_up', label: 'Handed to courier', icon: Truck };
    case 'picked_up':
      return order.fulfillment === 'delivery'
        ? { to: 'delivered', label: 'Delivered', icon: Check }
        : null;
    default:
      return null;
  }
}

/** Ending an order early: reject (before accepting), cancel, or failed delivery. */
export function stopStep(order: Order): { to: OrderStatus; label: string } | null {
  if (order.status === 'received') return { to: 'rejected', label: 'Reject' };
  if (['accepted', 'preparing', 'ready_for_pickup'].includes(order.status)) {
    return { to: 'cancelled', label: 'Cancel order' };
  }
  if (order.status === 'picked_up' && order.fulfillment === 'delivery' && !courierHasIt(order)) {
    return { to: 'failed', label: 'Delivery failed' };
  }
  return null;
}

/** The next-step button plus a stop button that asks for a reason. */
export function OrderActions({
  order,
  board,
  size = 'sm',
  stretch,
}: {
  order: Order;
  board?: BoardArgs;
  size?: 'sm' | 'default';
  /** Fill the width (cards). */
  stretch?: boolean;
}) {
  const [transition, { isLoading }] = useTransitionOrderMutation();
  const [stopping, setStopping] = useState(false);
  const next = nextStep(order);
  const stop = stopStep(order);

  const move = (to: OrderStatus, reason?: string) =>
    transition({ id: order.id, to, reason, board })
      .unwrap()
      .catch((e: unknown) => toast.error(errorMessage(e)));

  if (!next && !stop) return null;
  return (
    <div className={stretch ? 'flex w-full flex-wrap gap-2' : 'flex flex-wrap gap-2'}>
      {stop && (
        <Button
          variant="outline"
          size={size}
          disabled={isLoading}
          onClick={(e) => {
            e.stopPropagation();
            setStopping(true);
          }}
          className={cn(
            'hover:border-destructive/40 hover:text-destructive',
            stretch && 'flex-[1_1_auto]',
          )}
        >
          {order.status === 'received' && <X />}
          {stop.label}
        </Button>
      )}
      {next && (
        <Button
          size={size}
          disabled={isLoading}
          className={stretch ? 'flex-[999_1_auto]' : undefined}
          onClick={(e) => {
            e.stopPropagation();
            void move(next.to);
          }}
        >
          <next.icon /> {next.label}
        </Button>
      )}
      {stopping && stop && (
        <StopDialog
          order={order}
          label={stop.label}
          onClose={() => setStopping(false)}
          onConfirm={async (reason) => {
            await move(stop.to, reason || undefined);
            setStopping(false);
          }}
        />
      )}
    </div>
  );
}

const REASONS: Partial<Record<OrderStatus, string[]>> = {
  rejected: ['Too busy right now', 'Items sold out', 'Closing soon', 'Outside our delivery area'],
  cancelled: ['Customer asked to cancel', 'Items sold out', 'Kitchen problem'],
  failed: ['Customer not reachable', 'Wrong address', 'Order damaged'],
};

function StopDialog({
  order,
  label,
  onClose,
  onConfirm,
}: {
  order: Order;
  label: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const stop = stopStep(order)!;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>
            {label} #{order.number}?
          </DialogTitle>
          <DialogDescription>
            {order.customer.name} will be told. Pick a reason or write your own.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {(REASONS[stop.to] ?? []).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className="h-8 rounded-lg border px-3 text-sm transition-colors hover:border-input-hover aria-pressed:border-primary aria-pressed:bg-primary/8"
              aria-pressed={reason === r}
            >
              {r}
            </button>
          ))}
        </div>
        <Textarea
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (optional)"
          aria-label="Reason"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Keep the order
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onConfirm(reason.trim());
              setBusy(false);
            }}
          >
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
