import type { Express } from 'express';
import { courierDispatchRoutes, opsDispatchRoutes } from './dispatch.routes.js';
import type { Dispatch } from './dispatch.service.js';

export type { DispatchDeps } from './deps.js';
export { createDispatch, type Dispatch } from './dispatch.service.js';

/** Deliveries: matching couriers to accepted orders, offers, the job's steps, ops overrides. */
export function mountDispatchModule(app: Express, dispatch: Dispatch) {
  app.use(courierDispatchRoutes(dispatch));
  app.use('/ops', opsDispatchRoutes(dispatch));
}
