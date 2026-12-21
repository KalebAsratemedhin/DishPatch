import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { HEADERS } from '@dishpatch/contracts';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { authenticate, type GatewayAuth } from './auth/authenticate.js';
import { SERVICE } from './config.js';
import { serviceProxy } from './proxy.js';

export interface GatewayDeps {
  logger: Logger;
  internalToken: string;
  corsOrigins: string[];
  /** Service name → base URL. Requests to /api/<name>/* go there. */
  targets: Record<string, string>;
  auth: GatewayAuth;
  /** Middleware run before authentication (waking services, per-IP rate limits). */
  middleware?: RequestHandler[];
  /** Middleware run after authentication (`res.locals.actor` is set): per-API-key limits. */
  afterAuth?: RequestHandler[];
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
          allowedHeaders: [
            'content-type',
            'authorization',
            HEADERS.organizationId,
            HEADERS.apiKey,
            HEADERS.correlationId,
          ],
          exposedHeaders: [HEADERS.correlationId, 'RateLimit-Remaining', 'Retry-After'],
        }),
      );
    },
    routes: (app) => {
      const info = { service: SERVICE, routes: Object.keys(deps.targets).map((n) => `/api/${n}`) };
      app.get('/', (_req, res) => void res.json(info));

      if (deps.middleware?.length) app.use('/api', ...deps.middleware);
      app.use('/api', authenticate(deps.auth));
      if (deps.afterAuth?.length) app.use('/api', ...deps.afterAuth);
      app.get('/api', (_req, res) => void res.json(info));
      for (const [name, target] of Object.entries(deps.targets)) {
        app.use(
          `/api/${name}`,
          serviceProxy({ name, target, internalToken: deps.internalToken, logger: deps.logger }),
        );
      }
    },
  });
}
