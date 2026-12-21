import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { SERVICE } from './service.js';
import type { EventPublisher } from './infra/events.js';
import { devRoutes } from './modules/dev/dev.routes.js';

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
      // Each module mounts its routes here, e.g. mountOrdersModule(app, deps) from
      // modules/orders/index.ts (see the README's service layout).
    },
  });
}
