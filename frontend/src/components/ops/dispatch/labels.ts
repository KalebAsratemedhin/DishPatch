import type { DeliveryStatus, FailureReason } from '@dishpatch/contracts';

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  pending_assignment: 'Waiting for a courier',
  assigned: 'Heading to restaurant',
  courier_at_pickup: 'At the restaurant',
  picked_up: 'On the way',
  courier_at_dropoff: 'At the drop-off',
  delivered: 'Delivered',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const FAILURE_LABELS: Record<FailureReason, string> = {
  customer_unreachable: 'Customer unreachable',
  address_not_found: 'Address not found',
  refused: 'Refused',
  unsafe: 'Unsafe',
  other: 'Other',
};

export const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '–';

/** "in 4 min", "2 min ago". */
export function relative(iso: string, now: number) {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (minutes === 0) return 'now';
  return minutes > 0 ? `in ${minutes} min` : `${-minutes} min ago`;
}
