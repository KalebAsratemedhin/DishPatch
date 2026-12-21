'use client';

import 'leaflet/dist/leaflet.css';
import type { GeoPoint } from '@dishpatch/contracts';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@dishpatch/ui/lib/utils';

/** Public OpenStreetMap tiles (their usage policy requires this attribution). */
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
const WORLD: [number, number] = [25, 10];
const STREET_ZOOM = 17;

/** The brand's map pin: a terracotta marker with a bowl, like the logo. */
const PIN_HTML = `<svg viewBox="0 0 32 40" width="40" height="50" aria-hidden="true">
  <path d="M16 1C8 1 1.5 7.3 1.5 15.2 1.5 26 16 39 16 39s14.5-13 14.5-23.8C30.5 7.3 24 1 16 1Z" fill="#b84a2b" stroke="#fff" stroke-width="2"/>
  <path d="M9.5 14.5h13a6.5 6.5 0 0 1-13 0Z" fill="#fff"/>
  <path d="M13 12c0-1.2 1.2-1.4 1.2-2.6M17.6 12c0-1.2 1.2-1.4 1.2-2.6" stroke="#fff" stroke-width="1.4" stroke-linecap="round" fill="none"/>
</svg>`;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface MapState {
  L: typeof Leaflet;
  map: Leaflet.Map;
  marker?: Leaflet.Marker;
  circle?: Leaflet.Circle;
}

export interface LocationMapProps {
  /** The pin, or null before one is placed. */
  position: GeoPoint | null;
  /** Draws the delivery area around the pin. */
  radiusKm?: number;
  /** Change it to move the view to `position` (e.g. after picking a search result). */
  focusKey?: number;
  /** A click on the map, or the end of a pin drag. */
  onPick: (point: GeoPoint) => void;
  className?: string;
}

/** An OpenStreetMap map (Leaflet) with a draggable pin and the delivery radius around it. */
export function LocationMap({ position, radiusKm, focusKey, onPick, className }: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const state = useRef<MapState | null>(null);
  const onPickRef = useRef(onPick);
  const initialPosition = useRef(position);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onPickRef.current = onPick;
  });

  // Create the map once (Leaflet needs the browser, so it is loaded here).
  useEffect(() => {
    let cancelled = false;
    let resize: ResizeObserver | undefined;
    void import('leaflet').then((module) => {
      const L = ((module as { default?: typeof Leaflet }).default ?? module) as typeof Leaflet;
      if (cancelled || !container.current) return;
      const start = initialPosition.current;
      const map = L.map(container.current, { zoomControl: false }).setView(
        start ? [start.lat, start.lng] : WORLD,
        start ? STREET_ZOOM : 2,
      );
      L.control.zoom({ position: 'bottomright' }).addTo(map);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
      map.attributionControl.setPrefix(false);
      map.on('click', (e: Leaflet.LeafletMouseEvent) =>
        onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }),
      );
      resize = new ResizeObserver(() => map.invalidateSize());
      resize.observe(container.current);
      state.current = { L, map };
      setReady(true);
    });
    return () => {
      cancelled = true;
      resize?.disconnect();
      state.current?.map.remove();
      state.current = null;
    };
  }, []);

  // Keep the pin and the delivery area in step with the props.
  useEffect(() => {
    const s = state.current;
    if (!ready || !s) return;
    if (!position) {
      s.marker?.remove();
      s.circle?.remove();
      s.marker = undefined;
      s.circle = undefined;
      return;
    }
    const at = s.L.latLng(position.lat, position.lng);
    if (s.marker) {
      s.marker.setLatLng(at);
    } else {
      const marker = s.L.marker(at, {
        draggable: true,
        autoPan: true,
        title: 'Your kitchen (drag to move)',
        icon: s.L.divIcon({
          className: 'dishpatch-map-pin',
          html: PIN_HTML,
          iconSize: [40, 50],
          iconAnchor: [20, 49],
        }),
      }).addTo(s.map);
      marker.on('dragend', () => {
        const { lat, lng } = marker.getLatLng();
        onPickRef.current({ lat, lng });
      });
      s.marker = marker;
    }
    if (radiusKm) {
      if (s.circle) {
        s.circle.setLatLng(at).setRadius(radiusKm * 1000);
      } else {
        s.circle = s.L.circle(at, {
          radius: radiusKm * 1000,
          color: '#b84a2b',
          weight: 1.5,
          dashArray: '6 6',
          fillColor: '#b84a2b',
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(s.map);
      }
    }
  }, [ready, position, radiusKm]);

  // Fly to the pin when asked (a search result), not on every click or drag.
  useEffect(() => {
    const s = state.current;
    if (!ready || !s || !position || focusKey === undefined) return;
    s.map.flyTo([position.lat, position.lng], Math.max(s.map.getZoom(), STREET_ZOOM), {
      animate: !prefersReducedMotion(),
      duration: 0.8,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when focusKey changes
  }, [ready, focusKey]);

  // Zoom out when the delivery area grows past the view.
  useEffect(() => {
    const s = state.current;
    if (!ready || !s?.circle) return;
    const timer = setTimeout(() => {
      const bounds = s.circle?.getBounds();
      if (bounds && !s.map.getBounds().contains(bounds)) {
        s.map.flyToBounds(bounds, { padding: [24, 24], animate: !prefersReducedMotion() });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [ready, radiusKm]);

  return (
    <div
      ref={container}
      role="application"
      aria-label="Map: click to place your kitchen, or drag the pin"
      className={cn(
        'dishpatch-map isolate z-0 overflow-hidden rounded-2xl bg-cream-deep',
        className,
      )}
    />
  );
}
