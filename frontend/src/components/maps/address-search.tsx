'use client';

import type { GeocodeResult } from '@dishpatch/contracts';
import { Loader2, MapPin, Search } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { useLazySearchAddressQuery } from '@/store/api/geocoding-api';

/**
 * Address search: runs when the user presses Enter or the button (the public OpenStreetMap
 * geocoder doesn't allow search-as-you-type), then lists the matches to pick from.
 */
export function AddressSearch({
  onSelect,
  placeholder = 'Search for your address, e.g. 10 Greek Street, London',
}: {
  onSelect: (result: GeocodeResult) => void;
  placeholder?: string;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [search, { data, isFetching, error, originalArgs }] = useLazySearchAddressQuery();
  const results = originalArgs === query.trim() ? (data ?? []) : [];

  function run() {
    const q = query.trim();
    if (q.length < 3) return;
    setActive(0);
    setOpen(true);
    void search(q, true);
  }

  function choose(result: GeocodeResult) {
    onSelect(result);
    setOpen(false);
    setQuery(result.address.line1);
    input.current?.blur();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Never submit the surrounding form from here.
      event.preventDefault();
      const highlighted = open ? results[active] : undefined;
      if (highlighted && !isFetching) choose(highlighted);
      else run();
    } else if (event.key === 'ArrowDown' && open && results.length) {
      event.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp' && open && results.length) {
      event.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  const showList = open && (isFetching || error || originalArgs === query.trim());

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(false);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => results.length && setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder={placeholder}
            aria-label="Search for an address"
            role="combobox"
            aria-expanded={Boolean(showList)}
            aria-controls={listId}
            aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            // Inline, so it wins over the app-wide input padding in globals.css.
            style={{ paddingLeft: '2.75rem' }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={run}
          disabled={query.trim().length < 3 || isFetching}
        >
          {isFetching ? <Loader2 className="animate-spin" /> : 'Search'}
        </Button>
      </div>

      {showList && (
        <div
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-[1000] mt-2 overflow-hidden rounded-2xl border bg-card p-1.5 shadow-[0_20px_50px_-20px_rgba(43,27,20,0.45)]"
        >
          {isFetching ? (
            <p className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Searching OpenStreetMap…
            </p>
          ) : error ? (
            <p className="px-3 py-3 text-sm text-destructive">{errorMessage(error)}</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              No places found. Try adding the city or postal code, or place the pin on the map.
            </p>
          ) : (
            results.map((result, i) => (
              <button
                key={`${result.location.lat},${result.location.lng}`}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(result)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                  i === active && 'bg-muted',
                )}
              >
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{result.address.line1}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {result.label}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
