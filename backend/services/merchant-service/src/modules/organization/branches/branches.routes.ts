import { idParam, requireOrgRole, requireScope, validateBody } from '@dishpatch/common';
import { branchBody, serviceHoursSchema, updateBranchBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { BranchesService } from './branches.service.js';

const branchId = (value: unknown) => idParam(value, 'Branch not found');

export function branchesRoutes(branches: BranchesService) {
  const router = Router();

  router.get('/branches', async (req, res) => {
    res.json(await branches.list(requireScope(req, 'branches:read')));
  });

  router.post('/branches', validateBody(branchBody), async (req, res) => {
    res.status(201).json(await branches.create(requireOrgRole(req, 'org_owner'), req.body));
  });

  router.get('/branches/:id', async (req, res) => {
    res.json(await branches.get(requireScope(req, 'branches:read'), branchId(req.params.id)));
  });

  router.patch('/branches/:id', validateBody(updateBranchBody), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    res.json(await branches.update(tenant, branchId(req.params.id), req.body));
  });

  router.put('/branches/:id/service-hours', validateBody(serviceHoursSchema), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    res.json(await branches.setServiceHours(tenant, branchId(req.params.id), req.body));
  });

  return router;
}
