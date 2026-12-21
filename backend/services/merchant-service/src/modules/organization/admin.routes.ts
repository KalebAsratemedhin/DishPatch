import { ForbiddenError, isPlatformAdmin, requireUser } from '@dishpatch/common';
import { Router } from 'express';
import type { OrganizationsService } from './organizations/organizations.service.js';

/** Platform admins only (the gateway checks too; this is the service's own check). */
export function adminRoutes(organizations: OrganizationsService) {
  const router = Router();

  router.use((req, _res, next) => {
    if (!isPlatformAdmin(requireUser(req))) throw new ForbiddenError('Platform admins only');
    next();
  });

  router.get('/organizations', async (_req, res) => {
    res.json(await organizations.listAll());
  });

  return router;
}
