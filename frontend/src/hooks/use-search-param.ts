'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
};

/**
 * A query-string value, read after hydration (null during server rendering). Unlike
 * useSearchParams it doesn't stop Next.js prerendering the page, so a form that only needs the
 * value for a redirect or a prefill is in the static HTML.
 */
export function useSearchParam(name: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
}
