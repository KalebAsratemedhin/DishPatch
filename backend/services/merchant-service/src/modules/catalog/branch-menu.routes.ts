import { idParam, requireOrgRole, validateBody } from '@dishpatch/common';
import { branchAvailabilityBody, branchOverrideBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { BranchMenuService } from './branch-menu.service.js';

const branchId = (value: unknown) => idParam(value, 'Branch not found');
const itemId = (value: unknown) => idParam(value, 'Item not found');

/** Per-branch menu state. Anyone at the branch runs the 86 board; managers set overrides. */
export function branchMenuRoutes(branchMenu: BranchMenuService) {
  const router = Router();

  router.get('/branches/:id/menu-states', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager', 'branch_staff');
    res.json(await branchMenu.states(tenant, branchId(req.params.id)));
  });

  router.put(
    '/branches/:id/items/:itemId/availability',
    validateBody(branchAvailabilityBody),
    async (req, res) => {
      const tenant = requireOrgRole(req, 'org_owner', 'branch_manager', 'branch_staff');
      res.json(
        await branchMenu.setAvailability(
          tenant,
          branchId(req.params.id),
          itemId(req.params.itemId),
          req.body,
        ),
      );
    },
  );

  router.put(
    '/branches/:id/items/:itemId/override',
    validateBody(branchOverrideBody),
    async (req, res) => {
      const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
      res.json(
        await branchMenu.setOverride(
          tenant,
          branchId(req.params.id),
          itemId(req.params.itemId),
          req.body,
        ),
      );
    },
  );

  return router;
}
