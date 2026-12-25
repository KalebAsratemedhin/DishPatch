import type { GeoPoint, ServiceHours } from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import { toBranch } from './mappers.js';

/** What other modules may know about a branch. */
export interface BranchInfo {
  id: string;
  organizationId: string;
  /** The restaurant's name (the organization). */
  organizationName: string;
  /** The restaurant's picture, if it has one. */
  coverPublicId: string | null;
  name: string;
  timezone: string;
  active: boolean;
  serviceHours: ServiceHours;
  location: GeoPoint;
  deliveryRadiusKm: number;
  address: { line1: string; city: string; postalCode: string | null; country: string };
  /** The branch's phone, else the restaurant's. */
  phone: string | null;
}

/** A branch of a listed restaurant, as discovery shows it. */
export type ListedBranch = BranchInfo;

/** Read-only branch lookups for other modules (they never query this module's tables). */
export interface BranchDirectory {
  find(branchId: string): Promise<BranchInfo | null>;
  /** Every branch of a listed restaurant, by name; none while it is unlisted. */
  ofListed(organizationId: string): Promise<BranchInfo[]>;
  /** How many branches each of these organizations has. */
  counts(organizationIds: string[]): Promise<Map<string, number>>;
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

type BranchRow = Parameters<typeof toBranch>[0] & {
  organization: { name: string; phone: string | null; coverPublicId: string | null };
};

function info(branch: BranchRow): BranchInfo {
  const dto = toBranch(branch);
  return {
    id: dto.id,
    organizationId: dto.organizationId,
    organizationName: branch.organization.name,
    coverPublicId: branch.organization.coverPublicId,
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
    phone: dto.phone ?? branch.organization.phone ?? null,
  };
}

/** What billing needs to know about an organization. */
export function createOrganizationDirectory(db: Db) {
  return {
    /** Its name and its owners' addresses; null when it doesn't exist. */
    async contact(organizationId: string) {
      const org = await db.organization.findUnique({
        where: { id: organizationId },
        select: {
          name: true,
          memberships: {
            where: { role: 'org_owner' },
            select: { email: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      return org && { name: org.name, ownerEmails: org.memberships.map((m) => m.email) };
    },
    branchCount: (organizationId: string) => db.branch.count({ where: { organizationId } }),
  };
}

export function createBranchDirectory(db: Db): BranchDirectory {
  return {
    async find(branchId) {
      const branch = await db.branch.findUnique({
        where: { id: branchId },
        include: {
          serviceHours: true,
          organization: { select: { name: true, phone: true, coverPublicId: true } },
        },
      });
      return branch ? info(branch) : null;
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
        include: {
          serviceHours: true,
          organization: { select: { name: true, phone: true, coverPublicId: true } },
        },
        orderBy: [{ organization: { name: 'asc' } }, { name: 'asc' }],
        take,
      });
      return rows.map(info);
    },
    async ofListed(organizationId) {
      const rows = await db.branch.findMany({
        where: { organizationId, organization: { listed: true } },
        include: {
          serviceHours: true,
          organization: { select: { name: true, phone: true, coverPublicId: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return rows.map(info);
    },
    async counts(organizationIds) {
      const rows = await db.branch.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: organizationIds } },
        _count: true,
      });
      return new Map(rows.map((row) => [row.organizationId, row._count]));
    },
    async idsOf(organizationId) {
      const rows = await db.branch.findMany({ where: { organizationId }, select: { id: true } });
      return rows.map((row) => row.id);
    },
  };
}
