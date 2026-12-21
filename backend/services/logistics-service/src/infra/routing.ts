import { cacheKey, type Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { GeoPoint } from '@dishpatch/contracts';

/** A road route's length and duration (by car, no traffic). */
export interface Leg {
  seconds: number;
  meters: number;
}

/** Road travel times. Null where the router has no answer: callers fall back to an estimate. */
export interface Routing {
  /** From each source to one destination. */
  toOne(sources: GeoPoint[], destination: GeoPoint): Promise<(Leg | null)[]>;
  route(from: GeoPoint, to: GeoPoint): Promise<Leg | null>;
}

const CACHE_SECONDS = 10 * 60;
/** The public OSRM server asks for at most one request a second. */
const MIN_GAP_MS = 1100;
const coord = (p: GeoPoint) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
// ~100 m cells: nearby points share cached answers.
const cell = (p: GeoPoint) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

/**
 * OSRM (by default the public demo server) behind a throttle and a short Redis cache. Failures and
 * timeouts give nulls, never errors: dispatch must work when the router doesn't.
 */
export function createOsrmRouting(options: {
  baseUrl: string;
  redis: Redis;
  logger: Logger;
  userAgent: string;
  timeoutMs?: number;
}): Routing {
  const base = options.baseUrl.replace(/\/$/, '');
  let queue: Promise<unknown> = Promise.resolve();
  let last = 0;

  // One request at a time, spaced out (per instance).
  function throttled<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const wait = last + MIN_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      return fn();
    });
    queue = run.catch(() => undefined);
    return run;
  }

  async function get<T>(path: string): Promise<T | null> {
    try {
      const res = await throttled(() =>
        fetch(`${base}${path}`, {
          headers: { 'user-agent': options.userAgent },
          signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
        }),
      );
      if (!res.ok) throw new Error(`OSRM ${res.status}`);
      const body = (await res.json()) as T & { code?: string };
      return body.code === 'Ok' ? body : null;
    } catch (err) {
      options.logger.warn(
        { err: (err as Error).message },
        'Routing unavailable; estimating instead',
      );
      return null;
    }
  }

  const key = (from: GeoPoint, to: GeoPoint) =>
    cacheKey('logistics', 'route', cell(from), cell(to));

  async function cached(from: GeoPoint, to: GeoPoint): Promise<Leg | null | undefined> {
    const hit = await options.redis.get(key(from, to)).catch(() => null);
    return hit ? (JSON.parse(hit) as Leg) : undefined;
  }
  async function remember(from: GeoPoint, to: GeoPoint, leg: Leg) {
    await options.redis
      .set(key(from, to), JSON.stringify(leg), 'EX', CACHE_SECONDS)
      .catch(() => undefined);
  }

  return {
    async toOne(sources, destination) {
      const results: (Leg | null)[] = await Promise.all(
        sources.map(async (s) => (await cached(s, destination)) ?? null),
      );
      const missing = sources.map((s, i) => (results[i] ? -1 : i)).filter((i) => i >= 0);
      if (missing.length === 0) return results;
      const points = [...missing.map((i) => sources[i]!), destination];
      const body = await get<{ durations: (number | null)[][]; distances: (number | null)[][] }>(
        `/table/v1/driving/${points.map(coord).join(';')}?sources=${missing.map((_, i) => i).join(';')}&destinations=${missing.length}&annotations=duration,distance`,
      );
      if (!body) return results;
      await Promise.all(
        missing.map(async (sourceIndex, row) => {
          const seconds = body.durations[row]?.[0];
          const meters = body.distances[row]?.[0];
          if (seconds == null || meters == null) return;
          const leg = { seconds: Math.round(seconds), meters: Math.round(meters) };
          results[sourceIndex] = leg;
          await remember(sources[sourceIndex]!, destination, leg);
        }),
      );
      return results;
    },

    async route(from, to) {
      const hit = await cached(from, to);
      if (hit) return hit;
      const body = await get<{ routes: { duration: number; distance: number }[] }>(
        `/route/v1/driving/${coord(from)};${coord(to)}?overview=false`,
      );
      const route = body?.routes[0];
      if (!route) return null;
      const leg = { seconds: Math.round(route.duration), meters: Math.round(route.distance) };
      await remember(from, to, leg);
      return leg;
    },
  };
}

/** No router (tests, or OSRM_URL unset): every answer comes from the fallback estimate. */
export const noRouting: Routing = {
  toOne: async (sources) => sources.map(() => null),
  route: async () => null,
};
