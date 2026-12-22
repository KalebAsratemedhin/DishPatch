import { NotFoundError, type Tenant } from '@dishpatch/common';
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
import type { OrganizationDeps } from '../deps.js';
import { toOrganization } from '../mappers.js';
import { eventMeta, membershipChangedEvent } from '../shared.js';

export type CreateOrganizationInput = z.output<typeof createOrganizationBody>;
export type UpdateOrganizationInput = z.output<typeof updateOrganizationBody>;

export function createOrganizationsService({
  db,
  events,
  billing,
}: Pick<OrganizationDeps, 'db' | 'events' | 'billing'>) {
  return {
    /** Organizations a user belongs to, with their role in each. */
    async listForUser(userId: string): Promise<MyOrganization[]> {
      const memberships = await db.membership.findMany({
        where: { userId },
        include: { organization: true, branch: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return memberships.map((m) => ({
        ...toOrganization(m.organization),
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
      return toOrganization(organization);
    },

    async get(tenant: Tenant): Promise<Organization> {
      const org = await db.organization.findUnique({ where: { id: tenant.organization.id } });
      if (!org) throw new NotFoundError('Organization not found');
      return toOrganization(org);
    },

    async update(tenant: Tenant, input: UpdateOrganizationInput): Promise<Organization> {
      const org = await db.organization.update({
        where: { id: tenant.organization.id },
        data: { name: input.name, phone: input.phone, listed: input.listed },
      });
      return toOrganization(org);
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
        ...toOrganization(o),
        branchCount: o._count.branches,
        memberCount: o._count.memberships,
        plan: plans.get(o.id)?.plan ?? 'starter',
        billingStatus: plans.get(o.id)?.status ?? 'active',
      }));
    },
  };
}

export type OrganizationsService = ReturnType<typeof createOrganizationsService>;
