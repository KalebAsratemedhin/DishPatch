import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { SERVICE } from './service.js';
import type { DocumentStore } from './infra/documents.js';
import type { Db } from './infra/db.js';
import type { EventPublisher } from './infra/events.js';
import { mountAnalyticsExport } from './modules/analytics-export.js';
import { devRoutes } from './modules/dev/dev.routes.js';
import { mountDispatchModule, type Dispatch } from './modules/dispatch/index.js';
import { mountTrackingModule, type Tracking } from './modules/tracking/index.js';
import { mountWorkforceModule, type Workforce } from './modules/workforce/index.js';

export interface AppDeps {
  logger: Logger;
  internalToken: string;
  events: EventPublisher;
  db: Db;
  documents: DocumentStore;
  now?: () => Date;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

export function buildApp(
  deps: AppDeps,
  workforce: Workforce,
  dispatch: Dispatch,
  tracking: Tracking,
) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      mountWorkforceModule(app, workforce);
      mountDispatchModule(app, dispatch);
      mountTrackingModule(app, tracking);
      mountAnalyticsExport(app, deps.db);
    },
  });
}
