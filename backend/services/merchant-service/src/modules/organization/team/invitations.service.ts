import { createHash, randomBytes } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError, type Tenant } from '@dishpatch/common';
import type { Invitation, InvitationPreview, inviteBody, UserActor } from '@dishpatch/contracts';
import type { z } from 'zod';
import { addToOutbox } from '../../../infra/events.js';
import type { OrganizationDeps } from '../deps.js';
import { toInvitation } from '../mappers.js';
import { membershipChangedEvent, ownBranchOnly } from '../shared.js';
import { invitationEmail } from './invitation-email.js';
import { assertBranchInOrganization, membershipCacheForgetter } from './memberships.js';

export type InviteInput = z.output<typeof inviteBody>;

const INVITATION_TTL_MS = 7 * 86_400_000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const pending = () => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });

/** Managers may only invite staff to their own branch. */
export function assertMayInvite(tenant: Tenant, input: Pick<InviteInput, 'role' | 'branchId'>) {
  if (!ownBranchOnly(tenant)) return;
  if (input.role !== 'branch_staff' || input.branchId !== tenant.organization.branchId) {
    throw new ForbiddenError('Managers can invite staff to their own branch only');
  }
}

/** Invitations by email: a single-use link that creates a membership when accepted. */
export function createInvitationsService({
  db,
  events,
  mailer,
  membershipCache,
  logger,
  appUrl,
}: OrganizationDeps) {
  const forgetMembership = membershipCacheForgetter(membershipCache, logger);

  /** Pending invitations the tenant may see: all, or a manager's own branch's. */
  const visible = (tenant: Tenant) => ({
    organizationId: tenant.organization.id,
    ...pending(),
    ...(ownBranchOnly(tenant) && { branchId: tenant.organization.branchId }),
  });

  return {
    async listPending(tenant: Tenant): Promise<Invitation[]> {
      const invitations = await db.invitation.findMany({
        where: visible(tenant),
        orderBy: { createdAt: 'desc' },
      });
      return invitations.map(toInvitation);
    },

    /** Creates an invitation (replacing any pending one for the address) and emails its link. */
    async invite(tenant: Tenant & { actor: UserActor }, input: InviteInput): Promise<Invitation> {
      const organizationId = tenant.organization.id;
      assertMayInvite(tenant, input);
      await assertBranchInOrganization(db, input.branchId, organizationId);

      const existing = await db.membership.findFirst({
        where: { organizationId, email: input.email },
      });
      if (existing) throw new ConflictError(`${input.email} is already a member`);

      const token = randomBytes(32).toString('base64url');
      const invitation = await db.$transaction(async (tx) => {
        await tx.invitation.updateMany({
          where: { organizationId, email: input.email, ...pending() },
          data: { revokedAt: new Date() },
        });
        return tx.invitation.create({
          data: {
            organizationId,
            email: input.email,
            role: input.role,
            branchId: input.branchId,
            tokenHash: hashToken(token),
            invitedById: tenant.actor.userId,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          },
          include: { organization: true, branch: true },
        });
      });

      // The invitation stands even if the email fails: it can be sent again.
      try {
        await mailer.send(
          invitationEmail({
            appUrl,
            to: invitation.email,
            inviterName: tenant.actor.name,
            organizationName: invitation.organization.name,
            role: invitation.role,
            branchName: invitation.branch?.name ?? null,
            token,
          }),
        );
      } catch (err) {
        logger.error({ err, invitationId: invitation.id }, 'Could not send the invitation email');
      }
      return toInvitation(invitation);
    },

    async revoke(tenant: Tenant, id: string): Promise<void> {
      const invitation = await db.invitation.findFirst({ where: { id, ...visible(tenant) } });
      if (!invitation) throw new NotFoundError('Invitation not found');
      await db.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
    },

    /** What the invitation page shows before accepting (no sign-in needed). */
    async preview(token: string): Promise<InvitationPreview> {
      const invitation = await db.invitation.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { organization: true, branch: true },
      });
      if (!invitation || invitation.acceptedAt || invitation.revokedAt) {
        throw new NotFoundError('This invitation is no longer valid');
      }
      return {
        organizationName: invitation.organization.name,
        email: invitation.email,
        role: invitation.role,
        branchName: invitation.branch?.name ?? null,
        expired: invitation.expiresAt.getTime() <= Date.now(),
      };
    },

    /** Joins the organization, provided the user's email is the one invited. */
    async accept(user: UserActor, token: string): Promise<{ organizationId: string }> {
      const invitation = await db.invitation.findUnique({ where: { tokenHash: hashToken(token) } });
      if (
        !invitation ||
        invitation.acceptedAt ||
        invitation.revokedAt ||
        invitation.expiresAt.getTime() <= Date.now()
      ) {
        throw new NotFoundError('This invitation is no longer valid');
      }
      if (invitation.email !== user.email.toLowerCase()) {
        throw new ForbiddenError(
          `This invitation was sent to ${invitation.email}. Sign in with that address to accept it.`,
        );
      }

      const membership = await db.$transaction(async (tx) => {
        // Claim it atomically: of two concurrent accepts, only one wins.
        const claimed = await tx.invitation.updateMany({
          where: { id: invitation.id, acceptedAt: null },
          data: { acceptedAt: new Date() },
        });
        if (claimed.count === 0) throw new NotFoundError('This invitation is no longer valid');
        const exists = await tx.membership.findUnique({
          where: {
            organizationId_userId: {
              organizationId: invitation.organizationId,
              userId: user.userId,
            },
          },
        });
        if (exists) throw new ConflictError('You are already a member of this organization');
        const created = await tx.membership.create({
          data: {
            organizationId: invitation.organizationId,
            userId: user.userId,
            email: user.email,
            name: user.name,
            role: invitation.role,
            branchId: invitation.branchId,
          },
        });
        await addToOutbox(tx, [membershipChangedEvent(created, 'added')]);
        return created;
      });
      events.notify();
      await forgetMembership(user.userId, membership.organizationId);
      return { organizationId: membership.organizationId };
    },
  };
}

export type InvitationsService = ReturnType<typeof createInvitationsService>;
