import type { Express } from 'express';
import { createCouriersService } from './couriers.service.js';
import type { WorkforceDeps } from './deps.js';
import { createShiftsService } from './shifts.service.js';
import { courierRoutes, opsRoutes } from './workforce.routes.js';

export type { WorkforceDeps } from './deps.js';

export function createWorkforce(deps: WorkforceDeps) {
  const couriers = createCouriersService(deps);
  const shifts = createShiftsService(deps, couriers);
  return { couriers, shifts };
}
export type Workforce = ReturnType<typeof createWorkforce>;

/** Couriers, their onboarding and documents, zones and shifts. */
export function mountWorkforceModule(app: Express, workforce: Workforce) {
  app.use(courierRoutes(workforce.couriers, workforce.shifts));
  app.use('/ops', opsRoutes(workforce.couriers, workforce.shifts));
}
