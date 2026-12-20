import type { Redis } from 'ioredis';

/**
 * Read-through cache: returns the cached value or loads, stores (with TTL) and returns it.
 * Redis is a cache only: if it is unavailable, the loader result is returned uncached.
 */
export async function cacheAside<T>(
  redis: Redis,
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  try {
    const cached = await redis.get(key);
    if (cached !== null) return JSON.parse(cached) as T;
  } catch {
    // Treat Redis errors as a cache miss.
  }

  const value = await loader();
  try {
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Ignore: next read loads again.
  }
  return value;
}

export async function invalidate(redis: Redis, ...keys: string[]): Promise<void> {
  if (keys.length > 0) await redis.del(...keys);
}
