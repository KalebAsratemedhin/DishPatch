import { ConflictError, ForbiddenError, NotFoundError, type Tenant } from '@dishpatch/common';
import type { Member, MembershipLookup, updateMemberBody, UserActor } from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { addToOutbox } from '../../../infra/events.js';
import type { OrganizationDeps } from '../deps.js';
import { toMember } from '../mappers.js';
import { membershipChangedEvent, ownBranchOnly } from '../shared.js';
import { assertBranchInOrganization, membershipCacheForgetter } from './memberships.js';

export type UpdateMemberInput = z.output<typeof updateMemberBody>;

/** Refuses a change that would leave the organization without an owner. */
async function assertAnotherOwner(tx: Prisma.TransactionClient, organizationId: string) {
  const owners = await tx.membership.count({ where: { organizationId, role: 'org_owner' } });
  if (owners <= 1) throw new ConflictError('An organization needs at least one owner');
}

/** Members of an organization. Owners manage everyone; managers see their branch's people. */
export function createMembersService({
  db,
  events,
  membershipCache,
  logger,
}: Pick<OrganizationDeps, 'db' | 'events' | 'membershipCache' | 'logger'>) {
  const forgetMembership = membershipCacheForgetter(membershipCache, logger);

  return {
    async list(tenant: Tenant): Promise<Member[]> {
      const members = await db.membership.findMany({
        where: {
          organizationId: tenant.organization.id,
          ...(ownBranchOnly(tenant) && { branchId: tenant.organization.branchId }),
        },
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
      });
      return members.map(toMember);
    },

    /** Changes a member's role and branch (owners). */
    async update(tenant: Tenant, id: string, input: UpdateMemberInput): Promise<Member> {
      const organizationId = tenant.organization.id;
      await assertBranchInOrganization(db, input.branchId, organizationId);

      const member = await db.$transaction(async (tx) => {
        const current = await tx.membership.findFirst({ where: { id, organizationId } });
        if (!current) throw new NotFoundError('Member not found');
        if (current.role === 'org_owner' && input.role !== 'org_owner') {
          await assertAnotherOwner(tx, organizationId);
        }
        const updated = await tx.membership.update({
          where: { id },
          data: { role: input.role, branchId: input.branchId },
        });
        await addToOutbox(tx, [membershipChangedEvent(updated, 'updated')]);
        return updated;
      });
      events.notify();
      await forgetMembership(member.userId, organizationId);
      return toMember(member);
    },

    /** Owners remove anyone; any member can leave. The last owner can do neither. */
    async remove(tenant: Tenant & { actor: UserActor }, id: string): Promise<void> {
      const { actor } = tenant;
      const organizationId = tenant.organization.id;

      const removed = await db.$transaction(async (tx) => {
        const member = await tx.membership.findFirst({ where: { id, organizationId } });
        if (!member) throw new NotFoundError('Member not found');
        const self = member.userId === actor.userId;
        if (
          !self &&
          tenant.organization.role !== 'org_owner' &&
          actor.platformRole !== 'platform_admin'
        ) {
          throw new ForbiddenError('Only owners can remove other members');
        }
        if (member.role === 'org_owner') await assertAnotherOwner(tx, organizationId);
        await tx.membership.delete({ where: { id } });
        await addToOutbox(tx, [membershipChangedEvent(member, 'removed')]);
        return member;
      });
      events.notify();
      await forgetMembership(removed.userId, organizationId);
    },

    /** The gateway's lookup: a user's role in an organization, or null. */
    async lookup(userId: string, organizationId: string): Promise<MembershipLookup | null> {
      const membership = await db.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
      });
      return membership && { role: membership.role, branchId: membership.branchId };
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
