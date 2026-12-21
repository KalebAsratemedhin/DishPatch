import { idParam, validateBody } from '@dishpatch/common';
import { cartBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { MenuService } from './menu.service.js';

/** No sign-in: the gateway lists this path among its public routes. */
export function publicMenuRoutes(menus: MenuService) {
  const router = Router();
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
