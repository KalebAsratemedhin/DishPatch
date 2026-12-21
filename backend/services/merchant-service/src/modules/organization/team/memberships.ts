import { ValidationError, type Logger } from '@dishpatch/common';
import type { Db } from '../../../infra/db.js';
import type { MembershipCache } from '../deps.js';

/** Refuses a branch that doesn't belong to the organization. */
export async function assertBranchInOrganization(
  db: Db,
  branchId: string | null,
  organizationId: string,
) {
  if (!branchId) return;
  const branch = await db.branch.findFirst({ where: { id: branchId, organizationId } });
  if (!branch) throw new ValidationError(undefined, 'That branch is not part of this organization');
}

/**
 * Clears the gateway's cached membership after a change. Never fails the change: the cached
 * copy expires within a minute anyway.
 */
export function membershipCacheForgetter(cache: MembershipCache, logger: Logger) {
  return async (userId: string, organizationId: string) => {
    try {
      await cache.forget(userId, organizationId);
    } catch (err) {
      logger.warn({ err, userId }, 'Could not clear the cached membership');
    }
  };
}
