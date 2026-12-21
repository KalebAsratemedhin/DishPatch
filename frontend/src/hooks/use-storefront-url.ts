'use client';

import { useEffect, useState } from 'react';

let pending: Promise<string> | null = null;

function load(): Promise<string> {
  pending ??= fetch('/runtime-config')
    .then((res) => (res.ok ? (res.json() as Promise<{ storefrontUrl: string }>) : Promise.reject()))
    .then((config) => config.storefrontUrl)
    .catch((error: unknown) => {
      pending = null;
      throw error;
    });
  return pending;
}

/** The customer ordering site's address (STOREFRONT_URL), or null until it is known. */
export function useStorefrontUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((value) => live && setUrl(value))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return url;
}
