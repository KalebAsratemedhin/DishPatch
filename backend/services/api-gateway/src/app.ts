import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { HEADERS } from '@dishpatch/contracts';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { SERVICE } from './config.js';
import { serviceProxy } from './proxy.js';

export interface GatewayDeps {
  logger: Logger;
  internalToken: string;
  corsOrigins: string[];
  /** Service name → base URL. Requests to /api/<name>/* go there. */
  targets: Record<string, string>;
  /** Middleware run before proxying (rate limiting, waking services). */
  middleware?: RequestHandler[];
  readinessChecks?: Record<string, ReadinessCheck>;
}

export function buildApp(deps: GatewayDeps) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    readinessChecks: deps.readinessChecks,
    // Bodies are streamed to services untouched.
    parseJson: false,
    beforeAuth: (app) => {
      app.use(
        cors({
          origin: deps.corsOrigins,
          credentials: true,
          exposedHeaders: [HEADERS.correlationId, 'RateLimit-Remaining', 'Retry-After'],
        }),
      );
    },
    routes: (app) => {
      app.get('/', (_req, res) => {
        res.json({
          service: SERVICE,
          routes: Object.keys(deps.targets).map((name) => `/api/${name}`),
        });
      });

      if (deps.middleware?.length) app.use('/api', ...deps.middleware);
      for (const [name, target] of Object.entries(deps.targets)) {
        app.use(
          `/api/${name}`,
          serviceProxy({ name, target, internalToken: deps.internalToken, logger: deps.logger }),
        );
      }
    },
  });
}
