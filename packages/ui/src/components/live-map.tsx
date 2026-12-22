'use client';

import 'leaflet/dist/leaflet.css';
import type { GeoPoint } from '@dishpatch/contracts';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import {
  ATTRIBUTION,
  COURIER_HTML,
  HOME_PIN_HTML,
  PIN_HTML,
  prefersReducedMotion,
  TILE_URL,
} from '../lib/map';
import { cn } from '../lib/utils';

export interface MapMarker {
  /** Stable, so a marker glides to its new place instead of being redrawn. */
  id: string;
  kind: 'restaurant' | 'home' | 'courier';
  position: GeoPoint;
  /** Shown on hover, and read by screen readers. */
  label: string;
  onClick?: () => void;
}

const LOOKS = {
  restaurant: { html: PIN_HTML, size: [40, 50], anchor: [20, 49], z: 0 },
  home: { html: HOME_PIN_HTML, size: [40, 50], anchor: [20, 49], z: 0 },
  courier: { html: COURIER_HTML, size: [40, 40], anchor: [20, 20], z: 1000 },
} as const satisfies Record<
  MapMarker['kind'],
  { html: string; size: [number, number]; anchor: [number, number]; z: number }
>;

interface MapState {
  L: typeof Leaflet;
  map: Leaflet.Map;
  markers: Map<string, Leaflet.Marker>;
  path?: Leaflet.Polyline;
}

/**
 * A read-only OpenStreetMap map with markers that move. It frames them all, and does so again when
 * one appears or goes, or when one leaves the view; not while someone is looking around.
 */
export function LiveMap({
  markers,
  path,
  label,
  className,
}: {
  markers: MapMarker[];
  /** A line to draw, e.g. where the courier went. */
  path?: GeoPoint[];
  /** For screen readers: what the map shows. */
  label: string;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const state = useRef<MapState | null>(null);
  const latest = useRef(markers);
  const framed = useRef('');
  /** The person moved the map: stop following. */
  const explored = useRef(false);
  const [ready, setReady] = useState(false);

  // Create the map once (Leaflet needs the browser, so it is loaded here).
  useEffect(() => {
    let cancelled = false;
    let resize: ResizeObserver | undefined;
    void import('leaflet').then((module) => {
      const L = ((module as { default?: typeof Leaflet }).default ?? module) as typeof Leaflet;
      if (cancelled || !container.current) return;
      const map = L.map(container.current, { zoomControl: false, scrollWheelZoom: false });
      map.setView([25, 10], 2);
      L.control.zoom({ position: 'bottomright' }).addTo(map);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
      map.attributionControl.setPrefix(false);
      map.on('dragstart', () => {
        explored.current = true;
      });
      resize = new ResizeObserver(() => map.invalidateSize());
      resize.observe(container.current);
      state.current = { L, map, markers: new Map() };
      setReady(true);
    });
    return () => {
      cancelled = true;
      resize?.disconnect();
      state.current?.map.remove();
      state.current = null;
      framed.current = '';
      setReady(false);
    };
  }, []);

  useEffect(() => {
    latest.current = markers;
    const s = state.current;
    if (!ready || !s) return;
    const ids = new Set(markers.map((m) => m.id));
    for (const [id, marker] of s.markers) {
      if (ids.has(id)) continue;
      marker.remove();
      s.markers.delete(id);
    }
    for (const m of markers) {
      const at = s.L.latLng(m.position.lat, m.position.lng);
      const existing = s.markers.get(m.id);
      if (existing) {
        if (!existing.getLatLng().equals(at)) existing.setLatLng(at);
        existing.setTooltipContent(textNode(m.label));
        continue;
      }
      const look = LOOKS[m.kind];
      const marker = s.L.marker(at, {
        alt: m.label,
        keyboard: Boolean(m.onClick),
        zIndexOffset: look.z,
        icon: s.L.divIcon({
          className: cn('dishpatch-map-pin', m.kind === 'courier' && 'dishpatch-map-courier'),
          html: look.html,
          iconSize: [...look.size],
          iconAnchor: [...look.anchor],
        }),
      })
        .bindTooltip(textNode(m.label), { direction: 'top', offset: [0, -look.anchor[1]] })
        .addTo(s.map);
      marker.on('click', () => latest.current.find((x) => x.id === m.id)?.onClick?.());
      s.markers.set(m.id, marker);
    }

    if (markers.length === 0) return;
    const bounds = s.L.latLngBounds(markers.map((m) => [m.position.lat, m.position.lng]));
    const set = [...ids].sort().join();
    const first = framed.current === '';
    if (set !== framed.current || (!explored.current && !s.map.getBounds().contains(bounds))) {
      if (first || !explored.current) {
        s.map.fitBounds(bounds, {
          padding: [48, 48],
          maxZoom: 16,
          animate: !first && !prefersReducedMotion(),
        });
      }
      framed.current = set;
    }
  }, [ready, markers]);

  useEffect(() => {
    const s = state.current;
    if (!ready || !s) return;
    s.path?.remove();
    s.path = undefined;
    if (!path || path.length < 2) return;
    s.path = s.L.polyline(
      path.map((p) => [p.lat, p.lng]),
      { color: '#2f8f5b', weight: 4, opacity: 0.6, interactive: false },
    ).addTo(s.map);
  }, [ready, path]);

  return (
    <div
      ref={container}
      role="region"
      aria-label={label}
      className={cn(
        'dishpatch-map isolate z-0 overflow-hidden rounded-2xl bg-cream-deep',
        className,
      )}
    />
  );
}

/** Tooltips take HTML: names people typed must stay text. */
function textNode(text: string): HTMLElement {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}
