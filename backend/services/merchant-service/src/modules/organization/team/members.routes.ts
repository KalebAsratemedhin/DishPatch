import { idParam, requireOrgRole, requireUser, validateBody } from '@dishpatch/common';
import { updateMemberBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { MembersService } from './members.service.js';

const memberId = (value: unknown) => idParam(value, 'Member not found');

export function membersRoutes(members: MembersService) {
  const router = Router();

  router.get('/members', async (req, res) => {
    res.json(await members.list(requireOrgRole(req, 'org_owner', 'branch_manager')));
  });

  router.patch('/members/:id', validateBody(updateMemberBody), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    res.json(await members.update(tenant, memberId(req.params.id), req.body));
  });

  /** Any member may call this (to leave); the service decides who they may remove. */
  router.delete('/members/:id', async (req, res) => {
    const actor = requireUser(req);
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager', 'branch_staff');
    await members.remove({ ...tenant, actor }, memberId(req.params.id));
    res.status(204).end();
  });

  return router;
}
