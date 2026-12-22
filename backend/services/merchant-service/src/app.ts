import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import type { ImageStore } from './infra/images.js';
import type { MenuCache } from './infra/menu-cache.js';
import type { Payments } from './infra/payments.js';
import {
  createBilling,
  mountBillingModule,
  STRIPE_WEBHOOK_PATH,
  type EntitlementsCache,
} from './modules/billing/index.js';
import {
  createCatalogServices,
  createMenuDirectory,
  mountCatalogModule,
} from './modules/catalog/index.js';
import { devRoutes } from './modules/dev/dev.routes.js';
import { mountGeocodingModule, type GeocodingDeps } from './modules/geocoding/index.js';
import {
  createBranchDirectory,
  createOrganizationDirectory,
  createOrganizationServices,
  mountOrganizationModule,
  type OrganizationDeps,
} from './modules/organization/index.js';
import { SERVICE } from './service.js';

export interface AppDeps
  extends Omit<OrganizationDeps, 'onBranchChanged' | 'billing'>, GeocodingDeps {
  logger: Logger;
  internalToken: string;
  menuCache: MenuCache;
  images: ImageStore;
  payments: Payments;
  entitlementsCache: EntitlementsCache;
  /** The clock for menu availability and billing (tests move it). */
  now?: () => Date;
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Enables /dev/* routes (never in production). */
  devRoutes?: boolean;
}

/** Wires the modules together: each gets only the others' exported functions. */
export function createServices(deps: AppDeps) {
  const billing = createBilling({
    ...deps,
    organizations: {
      ...createOrganizationDirectory(deps.db),
      menuItemCount: createMenuDirectory(deps.db).itemCount,
    },
  });
  const catalog = createCatalogServices({
    ...deps,
    billing,
    branches: createBranchDirectory(deps.db),
  });
  const organization = createOrganizationServices({
    ...deps,
    billing,
    // A branch's hours, name or pause show in its public menu.
    onBranchChanged: (branchId) => deps.menuCache.forget([branchId]),
  });
  return { organization, catalog, billing };
}

export function buildApp(deps: AppDeps, services = createServices(deps)) {
  return createApp({
    service: SERVICE,
    logger: deps.logger,
    internalToken: deps.internalToken,
    readinessChecks: deps.readinessChecks,
    rawBodyPaths: [STRIPE_WEBHOOK_PATH],
    routes: (app) => {
      if (deps.devRoutes) app.use('/dev', devRoutes(deps.events));
      mountOrganizationModule(app, services.organization);
      mountCatalogModule(app, services.catalog);
      mountBillingModule(app, services.billing, deps.payments);
      mountGeocodingModule(app, deps);
    },
  });
}
