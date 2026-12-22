'use client';

import type { DispatchBoard } from '@dishpatch/contracts';
import { LiveMap, type MapMarker } from '@dishpatch/ui/components/live-map';
import { useMemo } from 'react';
import { AVAILABILITY_LABELS } from '@/lib/workforce';
import { DELIVERY_STATUS_LABELS } from './labels';

/** Couriers on shift, restaurants with a waiting order, and where picked-up orders are going. */
export function DispatchMap({
  board,
  onOpen,
}: {
  board: DispatchBoard;
  onOpen: (deliveryId: string) => void;
}) {
  const markers = useMemo((): MapMarker[] => {
    const list: MapMarker[] = [];
    for (const d of [...board.unassigned, ...board.active]) {
      const collected = d.status === 'picked_up' || d.status === 'courier_at_dropoff';
      list.push({
        id: `${collected ? 'home' : 'pickup'}-${d.id}`,
        kind: collected ? 'home' : 'restaurant',
        position: (collected ? d.dropoff : d.pickup).location,
        label: `#${d.orderNumber} ${d.restaurantName} · ${DELIVERY_STATUS_LABELS[d.status]}`,
        onClick: () => onOpen(d.id),
      });
    }
    for (const c of board.couriers) {
      if (!c.location) continue;
      list.push({
        id: `courier-${c.id}`,
        kind: 'courier',
        position: c.location,
        label: `${c.name} · ${AVAILABILITY_LABELS[c.availability]}`,
        onClick: c.deliveryId ? () => onOpen(c.deliveryId!) : undefined,
      });
    }
    return list;
  }, [board, onOpen]);
  if (markers.length === 0) return null;
  return (
    <LiveMap markers={markers} label="Couriers and deliveries" className="mb-6 h-80 lg:h-96" />
  );
}
