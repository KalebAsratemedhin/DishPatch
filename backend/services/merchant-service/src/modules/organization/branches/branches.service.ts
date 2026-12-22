import {
  AppError,
  canAccessBranch,
  ForbiddenError,
  NotFoundError,
  visibleBranchId,
  type Tenant,
} from '@dishpatch/common';
import {
  branchCreated,
  branchUpdated,
  createEvent,
  type Branch,
  type branchBody,
  type ServiceHours,
  type updateBranchBody,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { addToOutbox } from '../../../infra/events.js';
import type { OrganizationDeps } from '../deps.js';
import { toBranch, toBranchSnapshot } from '../mappers.js';
import { eventMeta } from '../shared.js';

export type CreateBranchInput = z.output<typeof branchBody>;
export type UpdateBranchInput = z.output<typeof updateBranchBody>;

export class AddressNotFoundError extends AppError {
  constructor() {
    super(
      422,
      'ADDRESS_NOT_FOUND',
      'We could not find this address on the map. Check it, or set the location by hand.',
    );
  }
}

const hoursRows = (hours: ServiceHours) =>
  hours.map((h) => ({ dayOfWeek: h.day, opensAt: h.opens, closesAt: h.closes }));

/** Branches: address and map position, delivery radius, opening hours. */
export function createBranchesService({
  db,
  events,
  geocoder,
  logger,
  billing,
  onBranchChanged,
}: Pick<
  OrganizationDeps,
  'db' | 'events' | 'geocoder' | 'logger' | 'billing' | 'onBranchChanged'
>) {
  /**
   * A branch of the tenant's organization. Branches of other organizations are reported as not
   * found (their existence is not revealed); other branches of the same organization as forbidden.
   */
  async function load(tenant: Tenant, id: string) {
    const branch = await db.branch.findFirst({
      where: { id, organizationId: tenant.organization.id },
      include: { serviceHours: true },
    });
    if (!branch) throw new NotFoundError('Branch not found');
    if (!canAccessBranch(tenant, branch.id)) {
      throw new ForbiddenError('You can only see your own branch');
    }
    return branch;
  }

  /** Commits a branch change and its branch.updated event together. */
  async function save(
    tenant: Tenant,
    branchId: string,
    change: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ): Promise<Branch> {
    const branch = await db.$transaction(async (tx) => {
      await change(tx);
      const updated = await tx.branch.findUniqueOrThrow({
        where: { id: branchId },
        include: { serviceHours: true },
      });
      await addToOutbox(tx, [
        createEvent(branchUpdated, toBranchSnapshot(updated), eventMeta(tenant.organization.id)),
      ]);
      return updated;
    });
    events.notify();
    await onBranchChanged?.(branchId).catch((err: unknown) =>
      logger.warn({ err, branchId }, 'Branch change listener failed'),
    );
    return toBranch(branch);
  }

  return {
    /** The branches the tenant may see: all of them, or a manager's or staff member's own. */
    async list(tenant: Tenant): Promise<Branch[]> {
      const only = visibleBranchId(tenant);
      const branches = await db.branch.findMany({
        where: { organizationId: tenant.organization.id, ...(only ? { id: only } : {}) },
        include: { serviceHours: true },
        orderBy: { createdAt: 'asc' },
      });
      return branches.map(toBranch);
    },

    async get(tenant: Tenant, id: string): Promise<Branch> {
      return toBranch(await load(tenant, id));
    },

    /** Without a location, the address is geocoded. */
    async create(tenant: Tenant, input: CreateBranchInput): Promise<Branch> {
      const location = input.location ?? (await geocoder.geocode(input.address));
      if (!location) throw new AddressNotFoundError();
      const organizationId = tenant.organization.id;

      const branch = await db.$transaction(async (tx) => {
        await billing.assertRoomFor(tx, organizationId, 'branches', () =>
          tx.branch.count({ where: { organizationId } }),
        );
        const created = await tx.branch.create({
          data: {
            organizationId,
            name: input.name,
            addressLine1: input.address.line1,
            addressLine2: input.address.line2,
            city: input.address.city,
            postalCode: input.address.postalCode,
            country: input.address.country,
            latitude: location.lat,
            longitude: location.lng,
            deliveryRadiusKm: input.deliveryRadiusKm,
            phone: input.phone,
            timezone: input.timezone,
            serviceHours: { create: hoursRows(input.serviceHours) },
          },
          include: { serviceHours: true },
        });
        await addToOutbox(tx, [
          createEvent(branchCreated, toBranchSnapshot(created), eventMeta(organizationId)),
        ]);
        return created;
      });
      events.notify();
      return toBranch(branch);
    },

    /** A new address without a new location is geocoded again. */
    async update(tenant: Tenant, id: string, input: UpdateBranchInput): Promise<Branch> {
      const branch = await load(tenant, id);
      let location = input.location;
      if (input.address && !location) {
        location = (await geocoder.geocode(input.address)) ?? undefined;
        if (!location) throw new AddressNotFoundError();
      }
      return save(tenant, branch.id, (tx) =>
        tx.branch.update({
          where: { id: branch.id },
          data: {
            name: input.name,
            ...(input.address && {
              addressLine1: input.address.line1,
              addressLine2: input.address.line2 ?? null,
              city: input.address.city,
              postalCode: input.address.postalCode ?? null,
              country: input.address.country,
            }),
            ...(location && { latitude: location.lat, longitude: location.lng }),
            deliveryRadiusKm: input.deliveryRadiusKm,
            phone: input.phone,
            timezone: input.timezone,
            active: input.active,
          },
        }),
      );
    },

    /** Replaces the branch's weekly opening hours. */
    async setServiceHours(tenant: Tenant, id: string, hours: ServiceHours): Promise<Branch> {
      const branch = await load(tenant, id);
      return save(tenant, branch.id, async (tx) => {
        await tx.serviceHours.deleteMany({ where: { branchId: branch.id } });
        await tx.serviceHours.createMany({
          data: hoursRows(hours).map((row) => ({ ...row, branchId: branch.id })),
        });
      });
    },
  };
}

export type BranchesService = ReturnType<typeof createBranchesService>;
