import type { Express } from 'express';
import {
  courierTrackingRoutes,
  opsTrackingRoutes,
  publicTrackingRoutes,
} from './tracking.routes.js';
import type { Tracking } from './tracking.service.js';

export type { TrackingDeps } from './deps.js';
export { createTracking, type Tracking } from './tracking.service.js';

/** Live positions: couriers report them, customers follow their delivery, ops see the trail. */
export function mountTrackingModule(app: Express, tracking: Tracking) {
  app.use('/public/tracking', publicTrackingRoutes(tracking));
  app.use(courierTrackingRoutes(tracking));
  app.use('/ops', opsTrackingRoutes(tracking));
}
