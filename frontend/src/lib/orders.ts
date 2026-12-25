import type { Order, OrderStatus, PaymentStatus } from '@dishpatch/contracts';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  received: 'New',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready_for_pickup: 'Ready',
  picked_up: 'Picked up',
  delivered: 'Delivered',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

/** For pickup orders "picked up" means the customer collected it. */
export const statusLabel = (order: Pick<Order, 'status' | 'fulfillment'>) =>
  order.status === 'picked_up' && order.fulfillment === 'pickup'
    ? 'Collected'
    : STATUS_LABELS[order.status];

export const STATUS_TONE: Record<
  OrderStatus,
  'neutral' | 'primary' | 'success' | 'warning' | 'destructive'
> = {
  received: 'primary',
  accepted: 'warning',
  preparing: 'warning',
  ready_for_pickup: 'success',
  picked_up: 'neutral',
  delivered: 'success',
  rejected: 'destructive',
  cancelled: 'destructive',
  failed: 'destructive',
};

/** "Web", "App", "Phone", or the partner's name. */
export function channelLabel(channel: string) {
  if (channel.startsWith('partner:')) {
    const name = channel.slice('partner:'.length);
    return name === 'api'
      ? 'Partner API'
      : name.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase());
  }
  return { web: 'Web', app: 'App', phone: 'Phone' }[channel] ?? channel;
}

/** "2× Margherita, Salad". */
export const itemsSummary = (order: Order) =>
  order.items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.name}` : i.name)).join(', ');

/** "just now", "4 min ago", "1 h 5 min ago". */
export function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
}

export const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** A short two-tone chime (no audio file), for new orders. */
export function playChime(context: AudioContext) {
  const start = context.currentTime;
  for (const [offset, frequency] of [
    [0, 880],
    [0.18, 1318.5],
  ] as const) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.5);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + 0.55);
  }
}

/** What the restaurant should know about online payment; null: the customer pays them directly. */
export const PAYMENT_LABELS: Record<PaymentStatus, string | null> = {
  none: null,
  pending: 'Not paid yet',
  paid: 'Paid online',
  refunding: 'Refunding',
  refunded: 'Refunded',
  expired: 'Never paid',
};
