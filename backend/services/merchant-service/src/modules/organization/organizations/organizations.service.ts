import { NotFoundError, ValidationError, type Tenant } from '@dishpatch/common';
import {
  createEvent,
  organizationCreated,
  type createOrganizationBody,
  type MyOrganization,
  type Organization,
  type OrganizationOverview,
  type updateOrganizationBody,
  type UserActor,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import { addToOutbox } from '../../../infra/events.js';
import { imageFolder } from '../../../infra/images.js';
import type { OrganizationDeps } from '../deps.js';
import { toOrganization } from '../mappers.js';
import { eventMeta, membershipChangedEvent } from '../shared.js';

export type CreateOrganizationInput = z.output<typeof createOrganizationBody>;
export type UpdateOrganizationInput = z.output<typeof updateOrganizationBody>;

export function createOrganizationsService({
  db,
  events,
  billing,
  images,
  logger,
  onBranchChanged,
}: Pick<OrganizationDeps, 'logger' | 'db' | 'events' | 'billing' | 'images' | 'onBranchChanged'>) {
  return {
    /** Organizations a user belongs to, with their role in each. */
    async listForUser(userId: string): Promise<MyOrganization[]> {
      const memberships = await db.membership.findMany({
        where: { userId },
        include: { organization: true, branch: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return memberships.map((m) => ({
        ...toOrganization(m.organization, images),
        role: m.role,
        branchId: m.branchId,
        branchName: m.branch?.name ?? null,
      }));
    },

    /** Any signed-in user can start an organization; they become its owner. */
    async create(owner: UserActor, input: CreateOrganizationInput): Promise<Organization> {
      const organization = await db.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: input.name, phone: input.phone, createdById: owner.userId },
        });
        const membership = await tx.membership.create({
          data: {
            organizationId: org.id,
            userId: owner.userId,
            email: owner.email,
            name: owner.name,
            role: 'org_owner',
          },
        });
        await addToOutbox(tx, [
          createEvent(
            organizationCreated,
            { organizationId: org.id, name: org.name, ownerUserId: owner.userId },
            eventMeta(org.id),
          ),
          membershipChangedEvent(membership, 'added'),
        ]);
        await billing.start(tx, org.id);
        return org;
      });
      events.notify();
      return toOrganization(organization, images);
    },

    async get(tenant: Tenant): Promise<Organization> {
      const org = await db.organization.findUnique({ where: { id: tenant.organization.id } });
      if (!org) throw new NotFoundError('Organization not found');
      return toOrganization(org, images);
    },

    async update(tenant: Tenant, input: UpdateOrganizationInput): Promise<Organization> {
      const { id } = tenant.organization;
      if (input.coverPublicId && !input.coverPublicId.startsWith(`${imageFolder(id)}/`)) {
        throw new ValidationError(undefined, 'Upload the image through Dishpatch first');
      }
      const org = await db.organization.update({
        where: { id },
        data: {
          name: input.name,
          phone: input.phone,
          listed: input.listed,
          coverPublicId: input.coverPublicId,
        },
        include: { branches: { select: { id: true } } },
      });
      // The name, phone and picture show in every branch's public menu.
      await Promise.all(org.branches.map((branch) => onBranchChanged?.(branch.id))).catch(
        (err: unknown) => logger.warn({ err, organizationId: id }, 'Could not drop cached menus'),
      );
      return toOrganization(org, images);
    },

    /** Every organization (platform admins). */
    async listAll(): Promise<OrganizationOverview[]> {
      const [organizations, plans] = await Promise.all([
        db.organization.findMany({
          include: { _count: { select: { branches: true, memberships: true } } },
          orderBy: { createdAt: 'desc' },
          take: 500,
        }),
        billing.plans(),
      ]);
      return organizations.map((o) => ({
        ...toOrganization(o, images),
        branchCount: o._count.branches,
        memberCount: o._count.memberships,
        plan: plans.get(o.id)?.plan ?? 'starter',
        billingStatus: plans.get(o.id)?.status ?? 'active',
      }));
    },
  };
}

export type OrganizationsService = ReturnType<typeof createOrganizationsService>;
