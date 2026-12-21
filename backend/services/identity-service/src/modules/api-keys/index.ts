import type { Express } from 'express';
import type { Db } from '../../infra/db.js';
import { apiKeysRoutes } from './api-keys.routes.js';
import { createApiKeysService, type ApiKeyCache } from './api-keys.service.js';
import { apiKeysInternalRoutes } from './internal.routes.js';

export type { ApiKeyCache } from './api-keys.service.js';

export function mountApiKeysModule(app: Express, db: Db, cache: ApiKeyCache) {
  const apiKeys = createApiKeysService(db, cache);
  app.use(apiKeysRoutes(apiKeys));
  // Service-to-service only: the gateway never forwards /internal paths.
  app.use('/internal', apiKeysInternalRoutes(apiKeys));
}
