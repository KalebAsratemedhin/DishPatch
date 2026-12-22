import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { SERVICE } from './service.js';
import type { EventPublisher } from './infra/events.js';
import { devRoutes } from './modules/dev/dev.routes.js';
import { mountAnalyticsModule, type Analytics } from './modules/analytics/index.js';
import { mountNotificationsModule, type Notifications } from './modules/notifications/index.js';

export interface AppDeps {
  logger: Logger;
  internalToken: string;
  events: EventPublisher;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

export function buildApp(deps: AppDeps, notifications: Notifications, analytics: Analytics) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      mountNotificationsModule(app, notifications);
      mountAnalyticsModule(app, analytics);
    },
  });
}
