import type { Express } from 'express';
import {
  geocodingRoutes,
  internalGeocodingRoutes,
  publicGeocodingRoutes,
} from './geocoding.routes.js';
import { createGeocodingService, type GeocodingDeps } from './geocoding.service.js';

export type { GeocodingDeps, LookupLimiter } from './geocoding.service.js';

export function mountGeocodingModule(app: Express, deps: GeocodingDeps) {
  const geocoding = createGeocodingService(deps);
  app.use(geocodingRoutes(geocoding));
  app.use(publicGeocodingRoutes(geocoding));
  app.use('/internal', internalGeocodingRoutes(geocoding));
}
