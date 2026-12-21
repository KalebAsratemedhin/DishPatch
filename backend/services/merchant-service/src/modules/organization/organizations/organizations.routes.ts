import { requireOrgRole, requireTenant, requireUser, validateBody } from '@dishpatch/common';
import { createOrganizationBody, updateOrganizationBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { OrganizationsService } from './organizations.service.js';

export function organizationsRoutes(organizations: OrganizationsService) {
  const router = Router();

  /** The caller's organizations (no organization header needed). */
  router.get('/organizations', async (req, res) => {
    res.json(await organizations.listForUser(requireUser(req).userId));
  });

  router.post('/organizations', validateBody(createOrganizationBody), async (req, res) => {
    res.status(201).json(await organizations.create(requireUser(req), req.body));
  });

  router.get('/organizations/current', async (req, res) => {
    res.json(await organizations.get(requireTenant(req)));
  });

  router.patch('/organizations/current', validateBody(updateOrganizationBody), async (req, res) => {
    res.json(await organizations.update(requireOrgRole(req, 'org_owner'), req.body));
  });

  return router;
}
