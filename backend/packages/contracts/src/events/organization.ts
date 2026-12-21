import { z } from 'zod';
import { ORG_ROLES } from '../auth.js';
import { addressSchema, geoPointSchema, serviceHoursSchema } from '../api/organization.js';
import { defineEvent } from '../envelope.js';

export const organizationCreated = defineEvent(
  'organization.created',
  1,
  z.object({ organizationId: z.string(), name: z.string(), ownerUserId: z.string() }),
);

/** Full branch state: consumers (logistics' zones, insights) keep their own copy from it. */
export const branchSnapshotSchema = z.object({
  branchId: z.string(),
  organizationId: z.string(),
  name: z.string(),
  address: addressSchema,
  location: geoPointSchema,
  deliveryRadiusKm: z.number(),
  timezone: z.string(),
  active: z.boolean(),
  serviceHours: serviceHoursSchema,
});
export type BranchSnapshot = z.infer<typeof branchSnapshotSchema>;

export const branchCreated = defineEvent('branch.created', 1, branchSnapshotSchema);
export const branchUpdated = defineEvent('branch.updated', 1, branchSnapshotSchema);

export const membershipChanged = defineEvent(
  'membership.changed',
  1,
  z.object({
    membershipId: z.string(),
    organizationId: z.string(),
    userId: z.string(),
    change: z.enum(['added', 'updated', 'removed']),
    /** Null when removed. */
    role: z.enum(ORG_ROLES).nullable(),
    branchId: z.string().nullable(),
  }),
);
