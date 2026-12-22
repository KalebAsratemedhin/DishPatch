import { timingSafeEqual } from 'node:crypto';
import { rateLimit, type Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { Request, RequestHandler, Response } from 'express';

export interface RateLimitOptions {
  redis: Redis;
  /** Requests allowed per minute for one key; a function when it depends on who is calling. */
  limitPerMinute: number | ((res: Response) => Promise<number>);
  /** The bucket a request counts against; null skips the limit for it. */
  key: (req: Request, res: Response) => string | null;
  logger: Logger;
}

/** Fixed-window limit backed by Redis. Fails open: if Redis is unavailable, requests go through. */
export function rateLimiter({
  redis,
  limitPerMinute,
  key,
  logger,
}: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    const bucket = key(req, res);
    if (!bucket) {
      next();
      return;
    }
    try {
      const limit = typeof limitPerMinute === 'number' ? limitPerMinute : await limitPerMinute(res);
      const result = await rateLimit(redis, bucket, limit, 60);
      res.setHeader('RateLimit-Limit', limit);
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

/**
 * The caller's IP. Browsers reach the gateway through the frontend's same-origin proxy, so every
 * request comes from the frontend server; the proxy passes the visitor's IP along, and it is
 * believed only with the shared proxy secret (anyone can call the gateway directly).
 */
export function clientIpResolver(proxySecret: string | undefined) {
  const expected = proxySecret ? Buffer.from(proxySecret) : null;
  return (req: Request): string => {
    const presented = req.get('x-dishpatch-proxy');
    const forwarded = req.get('x-dishpatch-client-ip');
    if (expected && presented && forwarded) {
      const given = Buffer.from(presented);
      if (given.length === expected.length && timingSafeEqual(given, expected)) return forwarded;
    }
    return req.ip ?? 'unknown';
  };
}
