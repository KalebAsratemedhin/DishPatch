import { createApp, type Logger, type ReadinessCheck } from '@dishpatch/common';
import { devRoutes } from './modules/dev/dev.routes.js';
import { mountGeocodingModule, type GeocodingDeps } from './modules/geocoding/index.js';
import {
  createOrganizationServices,
  mountOrganizationModule,
  type OrganizationDeps,
} from './modules/organization/index.js';
import { SERVICE } from './service.js';

export interface AppDeps extends OrganizationDeps, GeocodingDeps {
  logger: Logger;
  internalToken: string;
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
      mountOrganizationModule(app, createOrganizationServices(deps));
      mountGeocodingModule(app, deps);
    },
  });
}
