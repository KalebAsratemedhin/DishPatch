import type {
  Actor,
  ApiKeyScope,
  CustomerActor,
  OrgRole,
  PlatformRole,
  TenantScope,
  UserActor,
} from '@dishpatch/contracts';
import type { Request } from 'express';
import { AppError, ForbiddenError, UnauthorizedError } from '../errors.js';

/** The verified caller, or a 401. */
export function requireActor(req: Request): Actor {
  if (!req.actor) throw new UnauthorizedError();
  return req.actor;
}

/** A signed-in person (not an API key), or a 401/403. */
export function requireUser(req: Request): UserActor {
  const actor = requireActor(req);
  if (actor.kind !== 'user') throw new ForbiddenError('This endpoint needs a signed-in user');
  return actor;
}

/** A signed-in storefront customer, or a 401/403. */
export function requireCustomer(req: Request): CustomerActor {
  const actor = requireActor(req);
  if (actor.kind !== 'customer') {
    throw new ForbiddenError('This endpoint needs a signed-in customer');
  }
  return actor;
}

/** The customer behind the request, if one is signed in (for endpoints guests may use too). */
export function optionalCustomer(req: Request): CustomerActor | null {
  return req.actor?.kind === 'customer' ? req.actor : null;
}

export interface Tenant {
  actor: Actor;
  organization: TenantScope;
}

/** The organization the request acts in (the gateway has already checked membership). */
export function requireTenant(req: Request): Tenant {
  const actor = requireActor(req);
  if (!actor.organization) {
    throw new AppError(400, 'ORGANIZATION_REQUIRED', 'Choose an organization (x-organization-id)');
  }
  return { actor, organization: actor.organization };
}

/** A signed-in user holding one of the platform roles (Dishpatch staff, couriers), or a 403. */
export function requirePlatformRole(req: Request, ...roles: PlatformRole[]): UserActor {
  const user = requireUser(req);
  if (!user.platformRole || !roles.includes(user.platformRole)) {
    throw new ForbiddenError('Not allowed for your account');
  }
  return user;
}

export function isPlatformAdmin(actor: Actor): boolean {
  return actor.kind === 'user' && actor.platformRole === 'platform_admin';
}

/**
 * The request's organization, provided the caller holds one of `roles` in it. Platform admins
 * pass every role check. API keys never hold a role: guard their routes with requireScope().
 */
export function requireOrgRole(req: Request, ...roles: OrgRole[]): Tenant {
  const tenant = requireTenant(req);
  if (isPlatformAdmin(tenant.actor)) return tenant;
  const role = tenant.organization.role;
  if (tenant.actor.kind !== 'user' || !role || !roles.includes(role)) {
    throw new ForbiddenError('Your role does not allow this');
  }
  return tenant;
}

/** The request's organization for an API key holding `scope`, or for any member. */
export function requireScope(req: Request, scope: ApiKeyScope): Tenant {
  const tenant = requireTenant(req);
  if (tenant.actor.kind === 'api_key' && !tenant.actor.scopes.includes(scope)) {
    throw new ForbiddenError(`API key is missing the ${scope} scope`);
  }
  return tenant;
}

/**
 * Whether the caller may see a branch of their organization: owners, admins and organization-wide
 * API keys see all of them; managers and staff only their own.
 */
export function canAccessBranch(tenant: Tenant, branchId: string): boolean {
  if (isPlatformAdmin(tenant.actor) || tenant.actor.kind === 'api_key') return true;
  const { role, branchId: own } = tenant.organization;
  return role === 'org_owner' || own === branchId;
}

/** Branch filter for list queries: undefined means every branch of the organization. */
export function visibleBranchId(tenant: Tenant): string | undefined {
  if (isPlatformAdmin(tenant.actor) || tenant.actor.kind === 'api_key') return undefined;
  return tenant.organization.role === 'org_owner'
    ? undefined
    : (tenant.organization.branchId ?? undefined);
}
