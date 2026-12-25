'use client';

import { Button } from '@dishpatch/ui/components/button';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { Clock, LocateFixed, MapPin, Search, Store, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useSearchRestaurantsQuery } from '@/store';
import { RestaurantCard, useRatings } from './restaurant-card';

type Locating = 'idle' | 'locating' | 'denied' | 'unavailable';

/**
 * Finding a place to order from: by name, dish, street or city, near the customer (the browser's
 * location, rounded and kept only in the URL), and open now. The search lives in the URL, so it can
 * be shared and survives coming back from a menu.
 */
export function Discover() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const lat = params.get('lat');
  const lng = params.get('lng');
  const near = lat && lng ? { lat: Number(lat), lng: Number(lng) } : null;
  const openNow = params.get('open') === '1';

  const [text, setText] = useState(q);
  const [locating, setLocating] = useState<Locating>('idle');

  function update(next: {
    q?: string;
    near?: { lat: number; lng: number } | null;
    openNow?: boolean;
  }) {
    const search = new URLSearchParams(params);
    search.delete('near');
    if (next.q !== undefined) {
      if (next.q) search.set('q', next.q);
      else search.delete('q');
    }
    if (next.near !== undefined) {
      if (next.near) {
        // About 100 m: precise enough to sort and check delivery, without pinning a home.
        search.set('lat', next.near.lat.toFixed(3));
        search.set('lng', next.near.lng.toFixed(3));
      } else {
        search.delete('lat');
        search.delete('lng');
      }
    }
    if (next.openNow !== undefined) {
      if (next.openNow) search.set('open', '1');
      else search.delete('open');
    }
    const query = search.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  // Search after a pause in typing.
  useEffect(() => {
    if (text.trim() === q) return;
    const timer = setTimeout(() => update({ q: text.trim() }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing should trigger this
  }, [text]);

  function locate() {
    if (!('geolocation' in navigator)) {
      setLocating('unavailable');
      return;
    }
    setLocating('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating('idle');
        update({ near: { lat: position.coords.latitude, lng: position.coords.longitude } });
      },
      (error) => setLocating(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { maximumAge: 5 * 60_000, timeout: 15_000 },
    );
  }

  // "Near me" from the home page arrives as ?near=1.
  const askedNear = useRef(false);
  useEffect(() => {
    if (params.get('near') === '1' && !near && !askedNear.current) {
      askedNear.current = true;
      locate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const results = useSearchRestaurantsQuery({
    q: q || undefined,
    lat: near?.lat,
    lng: near?.lng,
    openNow: openNow ? 'true' : undefined,
    limit: 50,
  });
  const restaurants = results.data?.restaurants ?? [];
  const ratings = useRatings(restaurants);

  const chip =
    'inline-flex h-10 items-center gap-2 rounded-xl border border-cream/25 px-4 text-sm font-medium text-cream hover:bg-cream/10 disabled:opacity-60';

  return (
    <>
      <section className="bg-espresso text-cream">
        <div className="mx-auto w-full max-w-6xl px-5 pt-6 pb-10 sm:px-8">
          <h1 className="font-heading text-3xl font-semibold sm:text-4xl">Discover</h1>
          <p className="mt-1 text-cream/70">Restaurants ordering straight from their kitchen.</p>
          <div className="relative mt-6">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-espresso/50"
            />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && update({ q: text.trim() })}
              placeholder="Restaurant, dish, street or city"
              aria-label="Search restaurants"
              className="h-13 w-full rounded-2xl bg-cream pr-4 pl-12 text-base text-espresso outline-none placeholder:text-espresso/45 focus-visible:ring-4 focus-visible:ring-saffron/40 [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {near ? (
              <button
                type="button"
                onClick={() => update({ near: null })}
                className={cn(chip, 'bg-cream text-espresso hover:bg-cream/90')}
              >
                <MapPin className="size-4" /> Near you
                <X className="size-4 opacity-60" aria-label="Stop sorting by distance" />
              </button>
            ) : (
              <button
                type="button"
                onClick={locate}
                disabled={locating === 'locating'}
                className={chip}
              >
                <LocateFixed className="size-4" />
                {locating === 'locating' ? 'Finding you…' : 'Near me'}
              </button>
            )}
            <button
              type="button"
              aria-pressed={openNow}
              onClick={() => update({ openNow: !openNow })}
              className={cn(chip, openNow && 'bg-cream text-espresso hover:bg-cream/90')}
            >
              <Clock className="size-4" /> Open now
            </button>
          </div>
          {(locating === 'denied' || locating === 'unavailable') && (
            <p className="mt-3 text-sm text-cream/70" role="status">
              {locating === 'denied'
                ? 'Location is blocked for this site. Search by your street or city instead.'
                : 'We couldn’t get your location. Search by your street or city instead.'}
            </p>
          )}
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8">
        <p className="mb-5 text-sm text-muted-foreground" role="status">
          {results.isFetching && !results.data
            ? 'Searching…'
            : results.isError
              ? ''
              : `${restaurants.length} ${restaurants.length === 1 ? 'place' : 'places'}${q ? ` for “${q}”` : ''}${openNow ? ', open now' : ''}${near ? ', nearest first' : ''}`}
        </p>

        {results.isError ? (
          <div className="grid justify-items-center gap-3 py-16 text-center">
            <p className="text-destructive">{errorMessage(results.error)}</p>
            <Button variant="outline" onClick={() => results.refetch()}>
              Try again
            </Button>
          </div>
        ) : results.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-72 rounded-[1.5rem]" />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="grid justify-items-center gap-2 py-16 text-center">
            <Store className="size-8 text-muted-foreground/60" aria-hidden />
            <p className="font-medium">No restaurants found</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {q || openNow
                ? 'Try a shorter search, a dish, your city, or include places that are closed.'
                : 'No restaurants are listed on Dishpatch yet.'}
            </p>
            {(q || openNow) && (
              <Button
                variant="outline"
                className="mt-2"
                onClick={() => {
                  setText('');
                  update({ q: '', openNow: false });
                }}
              >
                Clear the search
              </Button>
            )}
          </div>
        ) : (
          <ul
            className={cn(
              'grid gap-4 sm:grid-cols-2 lg:grid-cols-3',
              results.isFetching && 'opacity-70 transition-opacity',
            )}
          >
            {restaurants.map((r) => (
              <li key={r.restaurantId}>
                <RestaurantCard restaurant={r} rating={ratings[r.restaurantId]} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
