import type { GeoPoint, ServiceHours } from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import { toBranch } from './mappers.js';

/** What other modules may know about a branch. */
export interface BranchInfo {
  id: string;
  organizationId: string;
  name: string;
  timezone: string;
  active: boolean;
  serviceHours: ServiceHours;
  location: GeoPoint;
  deliveryRadiusKm: number;
}

/** Read-only branch lookups for other modules (they never query this module's tables). */
export interface BranchDirectory {
  find(branchId: string): Promise<BranchInfo | null>;
  /** Ids of every branch of an organization. */
  idsOf(organizationId: string): Promise<string[]>;
}

export function createBranchDirectory(db: Db): BranchDirectory {
  return {
    async find(branchId) {
      const branch = await db.branch.findUnique({
        where: { id: branchId },
        include: { serviceHours: true },
      });
      if (!branch) return null;
      const dto = toBranch(branch);
      return {
        id: dto.id,
        organizationId: dto.organizationId,
        name: dto.name,
        timezone: dto.timezone,
        active: dto.active,
        serviceHours: dto.serviceHours,
        location: dto.location,
        deliveryRadiusKm: dto.deliveryRadiusKm,
      };
    },
    async idsOf(organizationId) {
      const rows = await db.branch.findMany({ where: { organizationId }, select: { id: true } });
      return rows.map((row) => row.id);
    },
  };
}
