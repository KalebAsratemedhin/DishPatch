import { z } from 'zod';
import { ORG_ROLES, type OrgRole } from '../auth.js';
import type { MenuImage } from './catalog.js';
import type { PlanId, SubscriptionStatus } from './billing.js';
import { emailSchema } from './identity.js';

/** Optional text; blank counts as absent. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value ? value : undefined))
    .optional();

export const createOrganizationBody = z.object({
  name: z.string().trim().min(2, 'Enter the business name').max(120),
  phone: optionalText(40),
});
export type CreateOrganizationBody = z.input<typeof createOrganizationBody>;

export const updateOrganizationBody = createOrganizationBody.partial().extend({
  /** Show the restaurant on the storefront's discover page and search. */
  listed: z.boolean().optional(),
  /** A Cloudinary public id from an upload signed by /catalog/images/signature; null removes it. */
  coverPublicId: z.string().min(1).max(255).nullable().optional(),
});
export type UpdateOrganizationBody = z.input<typeof updateOrganizationBody>;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Use HH:MM');

/** Opening ranges per weekday (0 = Sunday). Several ranges a day; no overnight ranges. */
export const serviceHoursSchema = z
  .array(
    z
      .object({ day: z.number().int().min(0).max(6), opens: time, closes: time })
      .refine((range) => range.closes > range.opens, {
        message: 'Closing time must be after opening time',
        path: ['closes'],
      }),
  )
  .max(21)
  .refine(
    (ranges) =>
      ranges.every((a, i) =>
        ranges.every(
          (b, j) => i === j || a.day !== b.day || a.closes <= b.opens || b.closes <= a.opens,
        ),
      ),
    { message: 'Opening ranges on the same day overlap' },
  );
export type ServiceHours = z.infer<typeof serviceHoursSchema>;

export const addressSchema = z.object({
  line1: z.string().trim().min(1, 'Enter the street address').max(200),
  line2: optionalText(200),
  city: z.string().trim().min(1, 'Enter the city').max(100),
  postalCode: optionalText(20),
  country: z.string().trim().min(2, 'Enter the country').max(100),
});
export type Address = z.infer<typeof addressSchema>;

export const geoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type GeoPoint = z.infer<typeof geoPointSchema>;

export const branchBody = z.object({
  name: z.string().trim().min(1, 'Name the branch').max(120),
  address: addressSchema,
  /** Leave out to geocode the address (OpenStreetMap Nominatim). */
  location: geoPointSchema.optional(),
  deliveryRadiusKm: z.number().min(0.5).max(50),
  phone: optionalText(40),
  timezone: z.string().min(1).max(64),
  serviceHours: serviceHoursSchema.default([]),
});
export type BranchBody = z.input<typeof branchBody>;

export const updateBranchBody = branchBody
  .omit({ serviceHours: true })
  .partial()
  .extend({ active: z.boolean().optional() });
export type UpdateBranchBody = z.input<typeof updateBranchBody>;

export const inviteBody = z
  .object({
    email: emailSchema,
    role: z.enum(ORG_ROLES),
    branchId: z.string().uuid().nullable().default(null),
  })
  .refine((invite) => (invite.role === 'org_owner') === (invite.branchId === null), {
    message: 'Owners cover every branch; managers and staff need a branch',
    path: ['branchId'],
  });
export type InviteBody = z.input<typeof inviteBody>;

export const updateMemberBody = z
  .object({ role: z.enum(ORG_ROLES), branchId: z.string().uuid().nullable() })
  .refine((member) => (member.role === 'org_owner') === (member.branchId === null), {
    message: 'Owners cover every branch; managers and staff need a branch',
    path: ['branchId'],
  });
export type UpdateMemberBody = z.input<typeof updateMemberBody>;

export const acceptInvitationBody = z.object({ token: z.string().min(1) });

export interface Organization {
  id: string;
  name: string;
  phone: string | null;
  /** Shown on the storefront's discover page and search. */
  listed: boolean;
  /** The picture customers see on the storefront. */
  cover: MenuImage | null;
  createdAt: string;
}

/** An organization the signed-in user belongs to, with their role in it. */
export interface MyOrganization extends Organization {
  role: OrgRole;
  branchId: string | null;
  branchName: string | null;
}

export interface Branch {
  id: string;
  organizationId: string;
  name: string;
  address: Address;
  location: GeoPoint;
  deliveryRadiusKm: number;
  phone: string | null;
  timezone: string;
  active: boolean;
  serviceHours: ServiceHours;
  createdAt: string;
  updatedAt: string;
}

export interface Member {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: OrgRole;
  branchId: string | null;
  createdAt: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: OrgRole;
  branchId: string | null;
  createdAt: string;
  expiresAt: string;
}

/** Public details shown on the invitation page before accepting. */
export interface InvitationPreview {
  organizationName: string;
  email: string;
  role: OrgRole;
  branchName: string | null;
  expired: boolean;
}

/** Gateway → merchant: the caller's membership in an organization. */
export interface MembershipLookup {
  role: OrgRole;
  branchId: string | null;
}

/** Platform admins: every organization, for the ops console. */
export interface OrganizationOverview extends Organization {
  branchCount: number;
  memberCount: number;
  plan: PlanId;
  billingStatus: SubscriptionStatus;
}
