'use client';

import type { DeliveryTracking } from '@dishpatch/contracts';
import { LiveMap, type MapMarker } from '@dishpatch/ui/components/live-map';
import { useMemo } from 'react';

/** The restaurant, the door, and the courier between them. */
export function TrackingMap({ view, className }: { view: DeliveryTracking; className?: string }) {
  const { restaurant, dropoff, position, courier } = view;
  const markers = useMemo((): MapMarker[] => {
    const list: MapMarker[] = [
      {
        id: 'restaurant',
        kind: 'restaurant',
        position: restaurant.location,
        label: restaurant.name,
      },
      { id: 'home', kind: 'home', position: dropoff, label: 'Drop-off' },
    ];
    if (position) {
      list.push({ id: 'courier', kind: 'courier', position, label: courier?.name ?? 'Courier' });
    }
    return list;
  }, [restaurant.location, restaurant.name, dropoff, position, courier?.name]);
  return <LiveMap markers={markers} label="Map of the delivery" className={className} />;
}
