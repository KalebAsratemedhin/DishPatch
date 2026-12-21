import type { GeoPoint, ServiceHours } from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import { toBranch } from './mappers.js';

/** What other modules may know about a branch. */
export interface BranchInfo {
  id: string;
  organizationId: string;
  /** The restaurant's name (the organization). */
  organizationName: string;
  name: string;
  timezone: string;
  active: boolean;
  serviceHours: ServiceHours;
  location: GeoPoint;
  deliveryRadiusKm: number;
}

/** A branch of a listed restaurant, as discovery shows it. */
export interface ListedBranch extends BranchInfo {
  address: { line1: string; city: string; postalCode: string | null; country: string };
}

/** Read-only branch lookups for other modules (they never query this module's tables). */
export interface BranchDirectory {
  find(branchId: string): Promise<BranchInfo | null>;
  /** Ids of every branch of an organization. */
  idsOf(organizationId: string): Promise<string[]>;
  /**
   * Branches of restaurants that opted into discovery, among `organizationIds`, optionally
   * narrowed to those whose restaurant name, branch name, street, postcode or city contains
   * `text`, or that belong to `alsoOrganizationIds`.
   */
  listed(filter: {
    organizationIds: string[];
    text?: string;
    alsoOrganizationIds?: string[];
    take: number;
  }): Promise<ListedBranch[]>;
}

export function createBranchDirectory(db: Db): BranchDirectory {
  return {
    async find(branchId) {
      const branch = await db.branch.findUnique({
        where: { id: branchId },
        include: { serviceHours: true, organization: { select: { name: true } } },
      });
      if (!branch) return null;
      const dto = toBranch(branch);
      return {
        id: dto.id,
        organizationId: dto.organizationId,
        organizationName: branch.organization.name,
        name: dto.name,
        timezone: dto.timezone,
        active: dto.active,
        serviceHours: dto.serviceHours,
        location: dto.location,
        deliveryRadiusKm: dto.deliveryRadiusKm,
      };
    },
    async listed({ organizationIds, text, alsoOrganizationIds = [], take }) {
      const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
      const rows = await db.branch.findMany({
        where: {
          organizationId: { in: organizationIds },
          organization: { listed: true },
          ...(text && {
            OR: [
              { name: contains(text) },
              { city: contains(text) },
              { addressLine1: contains(text) },
              { postalCode: contains(text) },
              { organization: { name: contains(text) } },
              { organizationId: { in: alsoOrganizationIds } },
            ],
          }),
        },
        include: { serviceHours: true, organization: { select: { name: true } } },
        orderBy: [{ organization: { name: 'asc' } }, { name: 'asc' }],
        take,
      });
      return rows.map((branch) => {
        const dto = toBranch(branch);
        return {
          id: dto.id,
          organizationId: dto.organizationId,
          organizationName: branch.organization.name,
          name: dto.name,
          timezone: dto.timezone,
          active: dto.active,
          serviceHours: dto.serviceHours,
          location: dto.location,
          deliveryRadiusKm: dto.deliveryRadiusKm,
          address: {
            line1: dto.address.line1,
            city: dto.address.city,
            postalCode: dto.address.postalCode ?? null,
            country: dto.address.country,
          },
        };
      });
    },
    async idsOf(organizationId) {
      const rows = await db.branch.findMany({ where: { organizationId }, select: { id: true } });
      return rows.map((row) => row.id);
    },
  };
}
