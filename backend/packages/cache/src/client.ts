import { Redis } from 'ioredis';

export type { Redis };

/**
 * Creates a Redis client. `rediss://` URLs (hosted Redis) use TLS automatically.
 * Free hosted plans allow few connections: create one client per service and share it.
 */
export function createRedis(url: string, connectionName: string): Redis {
  return new Redis(url, {
    connectionName,
    maxRetriesPerRequest: 2,
    // Commands wait for (re)connection, but never longer than this; callers then fall back
    // (cache miss, rate limiter fails open) instead of hanging.
    commandTimeout: 2_000,
  });
}
