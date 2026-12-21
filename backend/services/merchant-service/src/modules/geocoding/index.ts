import type { Express } from 'express';
import { geocodingRoutes } from './geocoding.routes.js';
import { createGeocodingService, type GeocodingDeps } from './geocoding.service.js';

export type { GeocodingDeps, LookupLimiter } from './geocoding.service.js';

export function mountGeocodingModule(app: Express, deps: GeocodingDeps) {
  app.use(geocodingRoutes(createGeocodingService(deps)));
}
