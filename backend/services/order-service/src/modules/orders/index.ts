import type { Express } from 'express';
import type { OrdersDeps } from './deps.js';
import { customerOrdersRoutes, ordersRoutes, publicOrdersRoutes } from './orders.routes.js';
import { createOrdersService } from './orders.service.js';

export type { OrdersDeps } from './deps.js';
export { createOrdersService, type OrdersService } from './orders.service.js';

/** Orders from every channel, their lifecycle, the live stream and branch order settings. */
export function mountOrdersModule(
  app: Express,
  deps: OrdersDeps,
  orders = createOrdersService(deps),
) {
  app.use(ordersRoutes(orders, deps.live));
  app.use('/public', publicOrdersRoutes(orders));
  app.use(customerOrdersRoutes(orders));
  return orders;
}
