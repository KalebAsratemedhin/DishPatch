import { cacheKey, withLock, type Redis } from '@dishpatch/cache';
import type { GeoPoint } from '@dishpatch/contracts';

export interface Located extends GeoPoint {
  at: Date;
}

/** Couriers' last shared positions (while on shift). Older than STALE_MS counts as unknown. */
export interface CourierLocations {
  set(courierId: string, point: GeoPoint, at: Date): Promise<void>;
  remove(courierId: string): Promise<void>;
  /** Recent positions of these couriers. */
  get(courierIds: string[], now: Date): Promise<Map<string, Located>>;
}

/** Runs `fn` unless another holder (any instance) has `key`. */
export interface Locks {
  run<T>(
    key: string,
    ttlMs: number,
    fn: () => Promise<T>,
  ): Promise<{ ran: true; value: T } | { ran: false }>;
}

export const STALE_MS = 3 * 60_000;
const GEO = cacheKey('logistics', 'courier-geo');
const SEEN = cacheKey('logistics', 'courier-seen');

/** Redis GEO set plus a last-seen hash (one Redis for every instance). */
export function createRedisLocations(redis: Redis): CourierLocations {
  return {
    async set(courierId, point, at) {
      await redis
        .multi()
        .geoadd(GEO, point.lng, point.lat, courierId)
        .hset(SEEN, courierId, String(at.getTime()))
        .exec();
    },
    async remove(courierId) {
      await redis.multi().zrem(GEO, courierId).hdel(SEEN, courierId).exec();
    },
    async get(courierIds, now) {
      const found = new Map<string, Located>();
      if (courierIds.length === 0) return found;
      const [positions, seen] = await Promise.all([
        redis.geopos(GEO, ...courierIds),
        redis.hmget(SEEN, ...courierIds),
      ]);
      courierIds.forEach((id, i) => {
        const pos = positions[i];
        const at = Number(seen[i]);
        if (!pos || !at || now.getTime() - at > STALE_MS) return;
        found.set(id, { lng: Number(pos[0]), lat: Number(pos[1]), at: new Date(at) });
      });
      return found;
    },
  };
}

export function createRedisLocks(redis: Redis): Locks {
  return {
    async run(key, ttlMs, fn) {
      const result = await withLock(redis, cacheKey('logistics', 'lock', key), ttlMs, fn);
      return result.acquired ? { ran: true, value: result.value } : { ran: false };
    },
  };
}

/** One process (tests). */
export function createMemoryLocations(): CourierLocations {
  const points = new Map<string, Located>();
  return {
    async set(courierId, point, at) {
      points.set(courierId, { ...point, at });
    },
    async remove(courierId) {
      points.delete(courierId);
    },
    async get(courierIds, now) {
      const found = new Map<string, Located>();
      for (const id of courierIds) {
        const p = points.get(id);
        if (p && now.getTime() - p.at.getTime() <= STALE_MS) found.set(id, p);
      }
      return found;
    },
  };
}

export function createMemoryLocks(): Locks {
  const held = new Set<string>();
  return {
    async run(key, _ttlMs, fn) {
      if (held.has(key)) return { ran: false };
      held.add(key);
      try {
        return { ran: true, value: await fn() };
      } finally {
        held.delete(key);
      }
    },
  };
}
