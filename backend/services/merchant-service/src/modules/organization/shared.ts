import type { Tenant } from '@dishpatch/common';
import { createEvent, membershipChanged } from '@dishpatch/contracts';
import type { Membership } from '../../generated/prisma/client.js';
import { SERVICE } from '../../service.js';

/** Envelope fields for events about an organization. */
export const eventMeta = (organizationId: string) => ({
  producer: SERVICE,
  tenantId: organizationId,
});

/** Platform admins and owners act on every branch; managers only on their own. */
export const ownBranchOnly = (tenant: Tenant) =>
  tenant.actor.kind === 'user' &&
  tenant.actor.platformRole !== 'platform_admin' &&
  tenant.organization.role === 'branch_manager';

/** A membership.changed event; `removed` carries no role or branch. */
export const membershipChangedEvent = (
  membership: Membership,
  change: 'added' | 'updated' | 'removed',
) =>
  createEvent(
    membershipChanged,
    {
      membershipId: membership.id,
      organizationId: membership.organizationId,
      userId: membership.userId,
      change,
      role: change === 'removed' ? null : membership.role,
      branchId: change === 'removed' ? null : membership.branchId,
    },
    eventMeta(membership.organizationId),
  );
