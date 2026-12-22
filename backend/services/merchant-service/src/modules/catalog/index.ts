import type { Express } from 'express';
import { branchMenuRoutes } from './branch-menu.routes.js';
import { createBranchMenuService } from './branch-menu.service.js';
import { catalogRoutes } from './catalog.routes.js';
import { createCatalogService } from './catalog.service.js';
import type { Db } from '../../infra/db.js';
import type { CatalogDeps } from './deps.js';
import { createDiscoveryService } from './discovery.service.js';
import { internalMenuRoutes, publicMenuRoutes } from './menu.routes.js';
import { createMenuService } from './menu.service.js';

export type { CatalogDeps } from './deps.js';

/** What billing needs to know about a menu. */
export const createMenuDirectory = (db: Db) => ({
  itemCount: (organizationId: string) => db.menuItem.count({ where: { organizationId } }),
});

/** The catalog module's use cases. */
export function createCatalogServices(deps: CatalogDeps) {
  return {
    catalog: createCatalogService(deps),
    branchMenu: createBranchMenuService(deps),
    menus: createMenuService(deps),
    discovery: createDiscoveryService(deps),
  };
}

export type CatalogServices = ReturnType<typeof createCatalogServices>;

/** Menus: the shared catalog, branch overrides and the 86 board, public menus, cart checks. */
export function mountCatalogModule(app: Express, services: CatalogServices) {
  app.use(catalogRoutes(services.catalog));
  app.use(branchMenuRoutes(services.branchMenu));
  app.use('/public', publicMenuRoutes(services.menus, services.discovery));
  app.use('/internal', internalMenuRoutes(services.menus));
}
