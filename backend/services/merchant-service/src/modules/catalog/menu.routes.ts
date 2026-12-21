import { idParam, parseQuery, validateBody } from '@dishpatch/common';
import { cartBody, restaurantSearchQuery } from '@dishpatch/contracts';
import { Router } from 'express';
import type { DiscoveryService } from './discovery.service.js';
import type { MenuService } from './menu.service.js';

/** No sign-in: the gateway lists this path among its public routes. */
export function publicMenuRoutes(menus: MenuService, discovery: DiscoveryService) {
  const router = Router();
  router.get('/restaurants', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await discovery.search(parseQuery(restaurantSearchQuery, req.query)));
  });
  router.get('/branches/:id/menu', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await menus.publicMenu(idParam(req.params.id, 'Branch not found')));
  });
  return router;
}

/** Service-to-service (order-service). The gateway never forwards /internal paths. */
export function internalMenuRoutes(menus: MenuService) {
  const router = Router();
  router.post('/carts/validate', validateBody(cartBody), async (req, res) => {
    res.json(await menus.validateCart(req.body));
  });
  return router;
}
