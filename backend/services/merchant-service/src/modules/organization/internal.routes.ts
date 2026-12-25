import { idParam, NotFoundError } from '@dishpatch/common';
import type { BranchLookup } from '@dishpatch/contracts';
import { Router } from 'express';
import type { OrganizationServices } from './index.js';

/** Called by the gateway (it never forwards /internal from outside). */
export function internalRoutes({
  members,
  directory: branches,
  paymentAccountOf,
}: Pick<OrganizationServices, 'members' | 'directory' | 'paymentAccountOf'>) {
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

  /** A branch's tenant, place and reach, for other services (order-service, logistics' dispatch). */
  router.get('/branches/:id', async (req, res) => {
    const branch = await branches.find(idParam(req.params.id, 'Branch not found'));
    if (!branch) throw new NotFoundError('Branch not found');
    const lookup: BranchLookup = {
      id: branch.id,
      organizationId: branch.organizationId,
      organizationName: branch.organizationName,
      name: branch.name,
      timezone: branch.timezone,
      active: branch.active,
      location: branch.location,
      deliveryRadiusKm: branch.deliveryRadiusKm,
      stripeAccountId: await paymentAccountOf(branch.organizationId),
      address: { ...branch.address, line2: null },
      phone: branch.phone,
    };
    res.json(lookup);
  });

  return router;
}
