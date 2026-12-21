import { z } from 'zod';

/** Roles held across the whole platform (Dishpatch staff and couriers). */
export const PLATFORM_ROLES = ['platform_admin', 'ops_dispatcher', 'courier'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** Roles inside one organization. Owners see every branch; the others only their own branch. */
export const ORG_ROLES = ['org_owner', 'branch_manager', 'branch_staff'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

/** What a partner API key may do. The gateway maps each scope to the routes it opens. */
export const API_KEY_SCOPES = ['branches:read', 'orders:read', 'orders:write'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Claims of the access token identity-service issues (JWT, HS256). */
export const accessTokenClaimsSchema = z.object({
  sub: z.string(),
  /** Session id: one per sign-in; revoking it invalidates the session's access tokens. */
  sid: z.string(),
  email: z.string(),
  name: z.string(),
  emailVerified: z.boolean(),
  platformRole: z.enum(PLATFORM_ROLES).nullable(),
});
export type AccessTokenClaims = z.infer<typeof accessTokenClaimsSchema>;

export const ACCESS_TOKEN_ISSUER = 'dishpatch-identity';
export const ACCESS_TOKEN_AUDIENCE = 'dishpatch';

const tenantSchema = z.object({
  id: z.string(),
  /** Null for a platform admin acting inside an organization they do not belong to. */
  role: z.enum(ORG_ROLES).nullable(),
  /** The branch a manager or staff member belongs to; null for owners (all branches). */
  branchId: z.string().nullable(),
});
export type TenantScope = z.infer<typeof tenantSchema>;

/**
 * Who is calling, as established by the gateway and passed to services in a signed header.
 * Services trust it only after checking the signature.
 */
export const actorSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('user'),
    userId: z.string(),
    sessionId: z.string(),
    email: z.string(),
    name: z.string(),
    emailVerified: z.boolean(),
    platformRole: z.enum(PLATFORM_ROLES).nullable(),
    /** Set when the request names an organization (x-organization-id) the user may act in. */
    organization: tenantSchema.nullable(),
  }),
  z.object({
    kind: z.literal('api_key'),
    apiKeyId: z.string(),
    scopes: z.array(z.enum(API_KEY_SCOPES)),
    organization: tenantSchema,
  }),
]);
export type Actor = z.infer<typeof actorSchema>;
export type UserActor = Extract<Actor, { kind: 'user' }>;
