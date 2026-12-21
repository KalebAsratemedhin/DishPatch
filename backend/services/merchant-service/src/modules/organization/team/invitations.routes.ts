import { idParam, requireOrgRole, requireUser, validateBody } from '@dishpatch/common';
import { acceptInvitationBody, inviteBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { InvitationsService } from './invitations.service.js';

export function invitationsRoutes(invitations: InvitationsService) {
  const router = Router();

  router.get('/invitations', async (req, res) => {
    res.json(await invitations.listPending(requireOrgRole(req, 'org_owner', 'branch_manager')));
  });

  router.post('/invitations', validateBody(inviteBody), async (req, res) => {
    const actor = requireUser(req);
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    res.status(201).json(await invitations.invite({ ...tenant, actor }, req.body));
  });

  router.delete('/invitations/:id', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    await invitations.revoke(tenant, idParam(req.params.id, 'Invitation not found'));
    res.status(204).end();
  });

  /** Public: the gateway lets this through without sign-in. */
  router.get('/invitations/lookup/:token', async (req, res) => {
    res.json(await invitations.preview(String(req.params.token)));
  });

  router.post('/invitations/accept', validateBody(acceptInvitationBody), async (req, res) => {
    res.status(201).json(await invitations.accept(requireUser(req), req.body.token));
  });

  return router;
}
