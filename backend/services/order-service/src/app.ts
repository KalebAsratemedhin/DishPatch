import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { devRoutes } from './modules/dev/dev.routes.js';
import {
  createOrdersService,
  mountOrdersModule,
  STRIPE_WEBHOOK_PATH,
  type OrdersDeps,
} from './modules/orders/index.js';
import { mountReviewsModule } from './modules/reviews/index.js';
import { mountAnalyticsExport } from './modules/orders/analytics-export.js';
import { SERVICE } from './service.js';

export interface AppDeps extends OrdersDeps {
  logger: Logger;
  internalToken: string;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

export function buildApp(deps: AppDeps, orders = createOrdersService(deps)) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    rawBodyPaths: [STRIPE_WEBHOOK_PATH],
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      mountOrdersModule(app, deps, orders);
      mountReviewsModule(app, { db: deps.db, events: deps.events, now: deps.now });
      mountAnalyticsExport(app, deps.db);
    },
  });
}
