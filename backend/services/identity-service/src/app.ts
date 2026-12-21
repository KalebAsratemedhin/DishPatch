import { createApp, type Logger, type Mailer, type ReadinessCheck } from '@dishpatch/common';
import type { Db } from './infra/db.js';
import type { EventPublisher } from './infra/events.js';
import { mountApiKeysModule, type ApiKeyCache } from './modules/api-keys/index.js';
import { mountAuthModule, type AuthSettings, type SessionDenylist } from './modules/auth/index.js';
import { mountCustomersModule } from './modules/customers/index.js';
import { devRoutes } from './modules/dev/dev.routes.js';
import { SERVICE } from './service.js';

export interface AppDeps {
  logger: Logger;
  internalToken: string;
  db: Db;
  events: EventPublisher;
  mailer: Mailer;
  denylist: SessionDenylist;
  apiKeyCache: ApiKeyCache;
  settings: AuthSettings;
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
      mountAuthModule(app, deps);
      mountCustomersModule(app, deps);
      mountApiKeysModule(app, deps.db, deps.apiKeyCache);
    },
  });
}
