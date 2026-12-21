import { idParam, NotFoundError } from '@dishpatch/common';
import { Router } from 'express';
import type { MembersService } from './team/members.service.js';

/** Called by the gateway (it never forwards /internal from outside). */
export function internalRoutes(members: MembersService) {
  const router = Router();

  /** Scopes a request to an organization: the caller's role there. */
  router.get('/memberships/:userId/:organizationId', async (req, res) => {
    const membership = await members.lookup(
      idParam(req.params.userId),
      idParam(req.params.organizationId),
    );
    if (!membership) throw new NotFoundError('Not a member');
    res.json(membership);
  });

  return router;
}
