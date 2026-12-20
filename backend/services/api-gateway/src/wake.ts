import type { Logger } from '@dishpatch/common';
import type { RequestHandler } from 'express';

export interface WakeOptions {
  /** Base URLs of the services to wake. */
  targets: string[];
  idleMs: number;
  logger: Logger;
  fetchFn?: typeof fetch;
}

/**
 * Free Render services sleep after 15 minutes without HTTP traffic, and a sleeping service stops
 * consuming RabbitMQ. When the gateway gets a request after being idle, it pings every service's
 * /health (no database access) so event consumers wake up too. Fire-and-forget: never delays the
 * request.
 */
export function wakeServices({
  targets,
  idleMs,
  logger,
  fetchFn = fetch,
}: WakeOptions): RequestHandler {
  let lastRequestAt = 0;

  return (_req, _res, next) => {
    const now = Date.now();
    const idle = now - lastRequestAt > idleMs;
    lastRequestAt = now;

    if (idle) {
      logger.info({ services: targets.length }, 'Waking backend services');
      for (const target of targets) {
        fetchFn(`${target.replace(/\/$/, '')}/health`, {
          signal: AbortSignal.timeout(90_000),
        }).catch((err: unknown) =>
          logger.warn(
            { target, err: err instanceof Error ? err.message : err },
            'Wake-up ping failed',
          ),
        );
      }
    }
    next();
  };
}
