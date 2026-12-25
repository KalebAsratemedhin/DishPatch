import type {
  Branch as BranchDto,
  BranchSnapshot,
  Invitation as InvitationDto,
  Member,
  Organization as OrganizationDto,
  ServiceHours as ServiceHoursDto,
} from '@dishpatch/contracts';
import type {
  Branch,
  Invitation,
  Membership,
  Organization,
  ServiceHours,
} from '../../generated/prisma/client.js';
import type { ImageStore } from '../../infra/images.js';

export type BranchWithHours = Branch & { serviceHours: ServiceHours[] };

export const toOrganization = (org: Organization, images: ImageStore): OrganizationDto => ({
  id: org.id,
  name: org.name,
  phone: org.phone,
  listed: org.listed,
  cover: org.coverPublicId ? images.urls(org.coverPublicId) : null,
  createdAt: org.createdAt.toISOString(),
});

const toHours = (rows: ServiceHours[]): ServiceHoursDto =>
  rows
    .map((row) => ({ day: row.dayOfWeek, opens: row.opensAt, closes: row.closesAt }))
    .sort((a, b) => a.day - b.day || a.opens.localeCompare(b.opens));

export const toBranch = (branch: BranchWithHours): BranchDto => ({
  id: branch.id,
  organizationId: branch.organizationId,
  name: branch.name,
  address: {
    line1: branch.addressLine1,
    line2: branch.addressLine2 ?? undefined,
    city: branch.city,
    postalCode: branch.postalCode ?? undefined,
    country: branch.country,
  },
  location: { lat: branch.latitude, lng: branch.longitude },
  deliveryRadiusKm: branch.deliveryRadiusKm,
  phone: branch.phone,
  timezone: branch.timezone,
  active: branch.active,
  serviceHours: toHours(branch.serviceHours),
  createdAt: branch.createdAt.toISOString(),
  updatedAt: branch.updatedAt.toISOString(),
});

export const toBranchSnapshot = (branch: BranchWithHours): BranchSnapshot => {
  const dto = toBranch(branch);
  return {
    branchId: dto.id,
    organizationId: dto.organizationId,
    name: dto.name,
    address: dto.address,
    location: dto.location,
    deliveryRadiusKm: dto.deliveryRadiusKm,
    timezone: dto.timezone,
    active: dto.active,
    serviceHours: dto.serviceHours,
  };
};

export const toMember = (m: Membership): Member => ({
  id: m.id,
  userId: m.userId,
  email: m.email,
  name: m.name,
  role: m.role,
  branchId: m.branchId,
  createdAt: m.createdAt.toISOString(),
});

export const toInvitation = (i: Invitation): InvitationDto => ({
  id: i.id,
  email: i.email,
  role: i.role,
  branchId: i.branchId,
  createdAt: i.createdAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
});
