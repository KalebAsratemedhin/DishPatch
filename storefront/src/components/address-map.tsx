'use client';

import type { Address, GeocodeResult, GeoPoint } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { LocationMap } from '@dishpatch/ui/components/location-map';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { AlertTriangle, Check, LocateFixed, Loader2, MapPin, Search } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { useLazyReverseGeocodeQuery, useLazySearchAddressQuery } from '@/store/api';

export interface DeliveryArea {
  center: GeoPoint;
  radiusKm: number;
  /** Shown on the restaurant's dot. */
  label?: string;
}

/** Straight-line distance in km (good enough to warn; the restaurant has the final say). */
function distanceKm(a: GeoPoint, b: GeoPoint) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const oneLine = (a: Address) => [a.line1, a.line2, a.postalCode, a.city].filter(Boolean).join(', ');

/**
 * Where exactly to deliver: search, use the phone's location, or tap/drag the pin. Placing the pin
 * offers the address found there for the form (filled in straight away while the street is
 * empty); the pin itself is what the courier navigates to.
 */
export function AddressMap({
  point,
  onPoint,
  onAddress,
  streetEmpty,
  area,
  className,
}: {
  point: GeoPoint | null;
  onPoint: (point: GeoPoint | null) => void;
  /** Fill the address fields from a search result or the pin's address. */
  onAddress: (address: Address) => void;
  /** Whether the street line is still blank (then a found address fills in by itself). */
  streetEmpty: boolean;
  area?: DeliveryArea;
  className?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The address at the pin, offered as a one-tap fill.
  const [found, setFound] = useState<Address | null>(null);
  const [search, searched] = useLazySearchAddressQuery();
  const [reverse, reversing] = useLazyReverseGeocodeQuery();
  const results = searched.originalArgs === query.trim() ? (searched.data ?? []) : [];
  const outside = point && area ? distanceKm(point, area.center) > area.radiusKm : false;

  async function lookUp(at: GeoPoint) {
    setFound(null);
    try {
      const place = await reverse(at, true).unwrap();
      if (streetEmpty) onAddress(place.address);
      else setFound(place.address);
    } catch {
      // No street there (a park, the sea): the pin still works, the form stays as typed.
    }
  }

  function place(at: GeoPoint, focus = false) {
    setNote(null);
    onPoint(at);
    if (focus) setFocusKey((k) => k + 1);
    void lookUp(at);
  }

  function runSearch() {
    const q = query.trim();
    if (q.length < 3) {
      setNote('Type at least 3 characters to search.');
      return;
    }
    setNote(null);
    setOpen(true);
    void search(q, true);
  }

  function choose(result: GeocodeResult) {
    setOpen(false);
    setNote(null);
    setFound(null);
    onPoint(result.location);
    onAddress(result.address);
    setFocusKey((k) => k + 1);
  }

  function locate() {
    if (!navigator.geolocation) {
      setNote('This browser can’t share your location. Search or tap the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        place({ lat: pos.coords.latitude, lng: pos.coords.longitude }, true);
      },
      (err) => {
        setLocating(false);
        setNote(
          err.code === err.PERMISSION_DENIED
            ? 'Location is blocked for this site. Search or tap the map instead.'
            : 'Couldn’t find your location. Search or tap the map instead.',
        );
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search for your address on the map"
            aria-controls={open ? listId : undefined}
            placeholder="Find your street, then fine-tune the pin"
            className="pl-9"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(false);
            }}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              // Enter searches the map; it mustn't place the order.
              if (e.key === 'Enter') {
                e.preventDefault();
                runSearch();
              }
              if (e.key === 'Escape') setOpen(false);
            }}
          />
        </div>
        <Button type="button" variant="outline" onClick={runSearch} disabled={searched.isFetching}>
          {searched.isFetching ? <Loader2 className="animate-spin" /> : <Search />}
          <span className="sr-only sm:not-sr-only">Search</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={locate}
          disabled={locating}
          aria-label="Use my location"
          title="Use my location"
        >
          {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
        </Button>
      </div>

      {open && !searched.isFetching && (
        <ul id={listId} className="grid overflow-hidden rounded-xl border bg-card text-sm">
          {searched.isError ? (
            <li className="px-3 py-2 text-destructive">{errorMessage(searched.error)}</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">
              No matches. Try the street and city, or tap the map.
            </li>
          ) : (
            results.map((r, i) => (
              <li
                key={`${r.location.lat},${r.location.lng},${i}`}
                className="border-t first:border-0"
              >
                <button
                  type="button"
                  onClick={() => choose(r)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted/60"
                >
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                  {r.label}
                </button>
              </li>
            ))
          )}
        </ul>
      )}

      <div className="relative">
        <LocationMap
          position={point}
          focusKey={focusKey}
          area={area}
          onPick={(at) => place(at)}
          pinTitle="Deliver here (drag to move)"
          label="Map: tap where the courier should bring your order, or drag the pin"
          className="h-56 w-full ring-1 ring-border sm:h-64"
        />
        {!point && (
          <p className="pointer-events-none absolute inset-x-3 top-3 z-[500] rounded-xl bg-card/95 px-3 py-2 text-sm shadow-sm">
            Tap the map where the courier should come
            {area ? ' (the dot is the restaurant)' : ''}.
          </p>
        )}
      </div>

      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {outside && (
        <p className="flex items-start gap-2 rounded-xl bg-warning/12 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          That pin is outside the area this restaurant delivers to. Pickup may be the way to go.
        </p>
      )}
      {point && found && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
          <span className="min-w-0 flex-1">
            Pin is at <span className="font-medium">{oneLine(found)}</span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              onAddress(found);
              setFound(null);
            }}
          >
            <Check /> Use this address
          </Button>
        </div>
      )}
      {point && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {reversing.isFetching ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Check className="size-3.5 text-success" />
            )}
            The courier will come to the pin.
          </span>
          <button
            type="button"
            className="underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => {
              onPoint(null);
              setFound(null);
            }}
          >
            Remove pin
          </button>
        </div>
      )}
    </div>
  );
}
