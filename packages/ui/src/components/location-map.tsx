'use client';

import 'leaflet/dist/leaflet.css';
import type { GeoPoint } from '@dishpatch/contracts';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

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
  area?: Leaflet.Circle;
  areaCentre?: Leaflet.CircleMarker;
}

const TERRACOTTA = '#b84a2b';
const ESPRESSO = '#2b1b14';

export interface LocationMapProps {
  /** The pin, or null before one is placed. */
  position: GeoPoint | null;
  /** Draws the delivery area around the pin. */
  radiusKm?: number;
  /** Change it to move the view to `position` (e.g. after picking a search result). */
  focusKey?: number;
  /** A fixed area to show, apart from the pin (e.g. where a restaurant delivers). */
  area?: { center: GeoPoint; radiusKm: number; label?: string };
  /** A click on the map, or the end of a pin drag. */
  onPick: (point: GeoPoint) => void;
  /** The pin's tooltip. */
  pinTitle?: string;
  /** For screen readers: what the map is for. */
  label?: string;
  className?: string;
}

/**
 * An OpenStreetMap map (Leaflet) with a draggable pin, optionally a radius around it (a branch's
 * delivery area) and a fixed area (where a restaurant delivers, around a customer's pin).
 */
export function LocationMap({
  position,
  radiusKm,
  focusKey,
  area,
  onPick,
  pinTitle = 'Your kitchen (drag to move)',
  label = 'Map: click to place your kitchen, or drag the pin',
  className,
}: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const state = useRef<MapState | null>(null);
  const onPickRef = useRef(onPick);
  const initialPosition = useRef(position);
  const initialArea = useRef(area);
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
      const around = initialArea.current;
      const map = L.map(container.current, { zoomControl: false });
      if (start) map.setView([start.lat, start.lng], STREET_ZOOM);
      else if (around) {
        // Fit the area (a circle's bounds need a map, so work them out from the radius).
        const dLat = around.radiusKm / 111;
        const dLng = around.radiusKm / (111 * Math.cos((around.center.lat * Math.PI) / 180));
        map.fitBounds(
          [
            [around.center.lat - dLat, around.center.lng - dLng],
            [around.center.lat + dLat, around.center.lng + dLng],
          ],
          { padding: [16, 16], maxZoom: STREET_ZOOM - 1 },
        );
      } else map.setView(WORLD, 2);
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
        title: pinTitle,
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
          color: TERRACOTTA,
          weight: 1.5,
          dashArray: '6 6',
          fillColor: TERRACOTTA,
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(s.map);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the title is set once with the pin
  }, [ready, position, radiusKm]);

  // The fixed area (drawn under the pin, not draggable).
  const areaKey = area ? `${area.center.lat},${area.center.lng},${area.radiusKm}` : '';
  useEffect(() => {
    const s = state.current;
    if (!ready || !s) return;
    s.area?.remove();
    s.areaCentre?.remove();
    s.area = undefined;
    s.areaCentre = undefined;
    if (!area) return;
    const centre = s.L.latLng(area.center.lat, area.center.lng);
    s.area = s.L.circle(centre, {
      radius: area.radiusKm * 1000,
      color: ESPRESSO,
      weight: 1.5,
      dashArray: '4 6',
      fillColor: ESPRESSO,
      fillOpacity: 0.05,
      interactive: false,
    }).addTo(s.map);
    s.areaCentre = s.L.circleMarker(centre, {
      radius: 6,
      color: '#fff',
      weight: 2,
      fillColor: ESPRESSO,
      fillOpacity: 1,
      interactive: Boolean(area.label),
    }).addTo(s.map);
    if (area.label) s.areaCentre.bindTooltip(area.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- areaKey stands for area
  }, [ready, areaKey]);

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
      aria-label={label}
      className={cn(
        'dishpatch-map isolate z-0 overflow-hidden rounded-2xl bg-cream-deep',
        className,
      )}
    />
  );
}
