import type { CustomerOrder, OrderStatus } from '@dishpatch/contracts';

/** How an order's status reads to the person who ordered it. */
export function customerStatus(
  order: Pick<CustomerOrder, 'status' | 'fulfillment' | 'paymentStatus'>,
): string {
  if (order.paymentStatus === 'pending') return 'Waiting for payment';
  const pickup = order.fulfillment === 'pickup';
  const labels: Record<OrderStatus, string> = {
    received: 'Waiting for the restaurant',
    accepted: 'Accepted',
    preparing: 'Being prepared',
    ready_for_pickup: pickup ? 'Ready to collect' : 'Waiting for the courier',
    picked_up: pickup ? 'Collected' : 'On its way',
    delivered: 'Delivered',
    rejected: 'Declined by the restaurant',
    cancelled: 'Cancelled',
    failed: 'Delivery failed',
  };
  return labels[order.status];
}

export const ACTIVE: OrderStatus[] = [
  'received',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
];
export const isActive = (order: Pick<CustomerOrder, 'status' | 'fulfillment'>) =>
  ACTIVE.includes(order.status) &&
  !(order.fulfillment === 'pickup' && order.status === 'picked_up');

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'destructive';
export function statusTone(order: Pick<CustomerOrder, 'status' | 'fulfillment'>): Tone {
  if (['rejected', 'cancelled', 'failed'].includes(order.status)) return 'destructive';
  if (order.status === 'received') return 'warning';
  if (isActive(order)) return 'primary';
  return 'success';
}

export const itemsSummary = (order: Pick<CustomerOrder, 'items'>) =>
  order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ');

export const placedAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Only same-site paths, so ?next= can't send someone elsewhere. */
export const safeNext = (next: string | null) =>
  next && next.startsWith('/') && !next.startsWith('//') ? next : null;
