import { cacheKey, rateLimit, type Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { RequestHandler } from 'express';

export interface RateLimitOptions {
  redis: Redis;
  limitPerMinute: number;
  logger: Logger;
}

/** Per-IP limit backed by Redis. Fails open: if Redis is unavailable, requests go through. */
export function rateLimitByIp({ redis, limitPerMinute, logger }: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    try {
      const result = await rateLimit(
        redis,
        cacheKey('gateway', 'rate', req.ip ?? 'unknown'),
        limitPerMinute,
        60,
      );
      res.setHeader('RateLimit-Limit', limitPerMinute);
      res.setHeader('RateLimit-Remaining', result.remaining);
      res.setHeader('RateLimit-Reset', result.resetSeconds);
      if (!result.allowed) {
        res.setHeader('Retry-After', result.resetSeconds);
        res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } });
        return;
      }
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err }, 'Rate limiter unavailable');
    }
    next();
  };
}
