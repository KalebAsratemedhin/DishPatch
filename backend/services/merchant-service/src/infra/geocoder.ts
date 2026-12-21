import { createHash } from 'node:crypto';
import { cacheKey, type Redis } from '@dishpatch/cache';
import { AppError, type Logger } from '@dishpatch/common';
import type { Address, GeocodeResult, GeoPoint } from '@dishpatch/contracts';

export interface Geocoder {
  /** The address's location, or null when it can't be found. */
  geocode(address: Address): Promise<GeoPoint | null>;
  /** Places matching a free-text query, best first. */
  search(query: string, options?: { limit?: number; language?: string }): Promise<GeocodeResult[]>;
  /** The address at a map position, or null (e.g. in the sea). */
  reverse(point: GeoPoint, options?: { language?: string }): Promise<GeocodeResult | null>;
}

export interface NominatimOptions {
  redis: Redis;
  baseUrl: string;
  userAgent: string;
  logger: Logger;
  fetchFn?: typeof fetch;
}

const CACHE_TTL_SECONDS = 30 * 86_400;
/** Nominatim's public server allows at most one request per second. */
const MIN_SPACING_MS = 1_100;
/** Beyond this many waiting lookups, refuse instead of making people wait for minutes. */
const MAX_QUEUED = 20;

export class GeocoderBusyError extends AppError {
  constructor() {
    super(503, 'GEOCODER_BUSY', 'Address lookup is busy. Try again in a few seconds.');
  }
}

/** The parts of a Nominatim result we use (jsonv2 with addressdetails=1). */
interface NominatimPlace {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  address?: Record<string, string | undefined>;
}

/** Nominatim's address parts → our address (street line, city, postal code, country). */
export function toAddress(place: NominatimPlace): Address {
  const a = place.address ?? {};
  const street = a.road ?? a.pedestrian ?? a.footway ?? a.square ?? a.place;
  const line1 =
    [a.house_number, street].filter(Boolean).join(' ') ||
    place.name ||
    place.display_name.split(',')[0]!.trim();
  const city =
    a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? a.county ?? a.state ?? '';
  return {
    line1,
    line2: undefined,
    city,
    postalCode: a.postcode,
    country: a.country ?? '',
  };
}

const toResult = (place: NominatimPlace): GeocodeResult => ({
  label: place.display_name,
  address: toAddress(place),
  location: { lat: Number(place.lat), lng: Number(place.lon) },
});

const hash = (value: string) => createHash('sha1').update(value).digest('hex');

/** "en-GB,en;q=0.9" → "en-GB,en"; Nominatim takes a comma-separated list. */
const languages = (header?: string) =>
  header
    ?.split(',')
    .map((part) => part.split(';')[0]!.trim())
    .filter((tag) => /^[a-zA-Z-]{2,12}$/.test(tag))
    .slice(0, 3)
    .join(',') || 'en';

/**
 * Geocoding with the public OpenStreetMap Nominatim server, within its usage policy: identifying
 * User-Agent, at most one request a second (one instance per service on free Render), and results
 * cached in Redis so each query is looked up once.
 */
export function createNominatimGeocoder({
  redis,
  baseUrl,
  userAgent,
  logger,
  fetchFn = fetch,
}: NominatimOptions): Geocoder {
  let queue: Promise<unknown> = Promise.resolve();
  let lastRequestAt = 0;
  let waiting = 0;

  const throttled = <T>(fn: () => Promise<T>): Promise<T> => {
    if (waiting >= MAX_QUEUED) return Promise.reject(new GeocoderBusyError());
    waiting += 1;
    const run = queue.then(async () => {
      const wait = lastRequestAt + MIN_SPACING_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      lastRequestAt = Date.now();
      return fn();
    });
    const settled = run.finally(() => {
      waiting -= 1;
    });
    queue = settled.catch(() => undefined);
    return settled;
  };

  /** A cached Nominatim request. Only non-empty answers are cached (a miss may be a typo). */
  async function request<T>(
    path: '/search' | '/reverse',
    params: Record<string, string>,
    isEmpty: (body: T) => boolean,
  ): Promise<T> {
    const key = cacheKey('merchant', 'geocode', path.slice(1), hash(JSON.stringify(params)));
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached) as T;
    } catch {
      // Treat as a cache miss.
    }

    const url = new URL(path, baseUrl);
    url.search = new URLSearchParams({ format: 'jsonv2', ...params }).toString();
    const body = await throttled(async () => {
      const response = await fetchFn(url, {
        headers: { 'user-agent': userAgent, accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Nominatim responded ${response.status}`);
      return (await response.json()) as T;
    });
    if (!isEmpty(body)) {
      await redis.set(key, JSON.stringify(body), 'EX', CACHE_TTL_SECONDS).catch(() => undefined);
    }
    return body;
  }

  return {
    async geocode(address) {
      const q = [address.line1, address.line2, address.postalCode, address.city, address.country]
        .filter(Boolean)
        .join(', ');
      const places = await request<NominatimPlace[]>(
        '/search',
        { q: q.toLowerCase(), limit: '1' },
        (body) => body.length === 0,
      );
      const first = places[0];
      if (!first) {
        logger.info({ query: q }, 'Address not found by the geocoder');
        return null;
      }
      return { lat: Number(first.lat), lng: Number(first.lon) };
    },

    async search(query, { limit = 5, language } = {}) {
      const places = await request<NominatimPlace[]>(
        '/search',
        {
          q: query.trim().toLowerCase(),
          limit: String(limit),
          addressdetails: '1',
          'accept-language': languages(language),
        },
        (body) => body.length === 0,
      );
      return places.map(toResult);
    },

    async reverse(point, { language } = {}) {
      // ~1 m precision: nearby clicks share a cache entry.
      const place = await request<NominatimPlace | { error: string }>(
        '/reverse',
        {
          lat: point.lat.toFixed(5),
          lon: point.lng.toFixed(5),
          zoom: '18',
          addressdetails: '1',
          'accept-language': languages(language),
        },
        (body) => 'error' in body,
      );
      return 'error' in place ? null : toResult(place);
    },
  };
}
