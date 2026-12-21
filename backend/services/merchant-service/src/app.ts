import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import type { ImageStore } from './infra/images.js';
import type { MenuCache } from './infra/menu-cache.js';
import { createCatalogServices, mountCatalogModule } from './modules/catalog/index.js';
import { devRoutes } from './modules/dev/dev.routes.js';
import { mountGeocodingModule, type GeocodingDeps } from './modules/geocoding/index.js';
import {
  createBranchDirectory,
  createOrganizationServices,
  mountOrganizationModule,
  type OrganizationDeps,
} from './modules/organization/index.js';
import { SERVICE } from './service.js';

export interface AppDeps extends Omit<OrganizationDeps, 'onBranchChanged'>, GeocodingDeps {
  logger: Logger;
  internalToken: string;
  menuCache: MenuCache;
  images: ImageStore;
  /** The clock for menu availability (tests move it). */
  now?: () => Date;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

/** Wires the modules together: each gets only the others' exported functions. */
export function createServices(deps: AppDeps) {
  const catalog = createCatalogServices({
    ...deps,
    branches: createBranchDirectory(deps.db),
  });
  const organization = createOrganizationServices({
    ...deps,
    // A branch's hours, name or pause show in its public menu.
    onBranchChanged: (branchId) => deps.menuCache.forget([branchId]),
  });
  return { organization, catalog };
}

export function buildApp(deps: AppDeps, services = createServices(deps)) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      mountOrganizationModule(app, services.organization);
      mountCatalogModule(app, services.catalog);
      mountGeocodingModule(app, deps);
    },
  });
}
