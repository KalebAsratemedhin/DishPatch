import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { SERVICE } from './service.js';
import type { EventPublisher } from './infra/events.js';
import { devRoutes } from './routes/dev.js';

export interface AppDeps {
  logger: Logger;
  internalToken: string;
  events: EventPublisher;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

export function buildApp(deps: AppDeps) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      // Module routers are mounted here, e.g. app.use('/organizations', organizationRoutes(...)).
    },
  });
}
