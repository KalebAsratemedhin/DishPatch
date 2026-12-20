import type { Redis } from 'ioredis';

// INCR and set the window expiry on first hit, atomically.
const RATE_LIMIT_SCRIPT = `
local count = redis.call("incr", KEYS[1])
if count == 1 then
  redis.call("expire", KEYS[1], ARGV[1])
end
return { count, redis.call("ttl", KEYS[1]) }`;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
}

/** Fixed-window rate limit: at most `limit` hits per `windowSeconds` for `key`. */
export async function rateLimit(
  redis: Redis,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const [count, ttl] = (await redis.eval(RATE_LIMIT_SCRIPT, 1, key, windowSeconds)) as [
    number,
    number,
  ];
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    resetSeconds: ttl > 0 ? ttl : windowSeconds,
  };
}
