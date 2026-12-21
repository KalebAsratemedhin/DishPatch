import type { Logger } from '@dishpatch/common';
import type { Express } from 'express';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import { customerTokenStore, Sessions, type SessionDenylist } from '../auth/sessions.js';
import type { AuthSettings } from '../auth/settings.js';
import { customerRoutes } from './customers.routes.js';
import { createCustomersService } from './customers.service.js';

export interface CustomersModuleDeps {
  db: Db;
  denylist: SessionDenylist;
  settings: AuthSettings;
  logger: Logger;
  events: EventPublisher;
}

/** Storefront customer accounts. */
export function mountCustomersModule(app: Express, deps: CustomersModuleDeps) {
  const sessions = new Sessions(
    customerTokenStore(deps.db),
    deps.denylist,
    deps.settings.refreshTokenTtlDays,
    deps.logger,
  );
  const customers = createCustomersService({
    db: deps.db,
    sessions,
    settings: deps.settings,
    events: deps.events,
  });
  app.use(customerRoutes(customers, { cookieSecure: deps.settings.cookieSecure }));
}
