import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '@dishpatch/common';
import {
  HEADERS,
  type Actor,
  type ApiKeyVerification,
  type MembershipLookup,
} from '@dishpatch/contracts';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { verifyAccessToken, verifyCustomerToken } from './access-token.js';
import {
  apiKeyMayCall,
  customerMayCall,
  isAdminRoute,
  isInternalRoute,
  isPublicRoute,
} from './routes.js';

export interface GatewayAuth {
  jwtSecret: string;
  /** True when the session was signed out (identity's Redis denylist). */
  isSessionRevoked(sessionId: string): Promise<boolean>;
  /** Resolves an API key through identity-service; null when it is invalid or revoked. */
  verifyApiKey(key: string): Promise<ApiKeyVerification | null>;
  /** The user's membership in an organization (merchant-service); null when not a member. */
  resolveMembership(userId: string, organizationId: string): Promise<MembershipLookup | null>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      /** Who the request is from; signed into the actor header when proxying. */
      actor?: Actor;
    }
  }
}

const uuid = z.uuid();

/**
 * Establishes who is calling and in which organization, before anything reaches a service:
 * - an `x-api-key` (partner integrations), limited to the routes its scopes open;
 * - or a bearer access token whose session has not been signed out: a staff user's, or a
 *   storefront customer's (only accepted on customer routes and public ones);
 * - and, when the request names an organization (`x-organization-id`), a membership in it.
 * Requests outside the caller's tenant scope are rejected here; services check it again.
 */
export function authenticate(auth: GatewayAuth): RequestHandler {
  const secret = new TextEncoder().encode(auth.jwtSecret);

  return async (req, res, next) => {
    const path = req.path;
    if (isInternalRoute(path)) throw new NotFoundError(`No route for ${req.method} ${req.path}`);
    const isPublic = isPublicRoute(req.method, path);
    const organizationId = req.get(HEADERS.organizationId);
    if (organizationId !== undefined && !uuid.safeParse(organizationId).success) {
      throw new AppError(400, 'BAD_ORGANIZATION', 'x-organization-id must be a UUID');
    }

    let actor: Actor | undefined;
    const apiKey = req.get(HEADERS.apiKey);
    const bearer = /^Bearer\s+(.+)$/i.exec(req.get('authorization') ?? '')?.[1];

    if (apiKey) {
      const key = await auth.verifyApiKey(apiKey);
      if (!key) throw new UnauthorizedError('Invalid API key');
      if (!apiKeyMayCall(key.scopes, req.method, path)) {
        throw new ForbiddenError('This API key cannot call this endpoint');
      }
      if (organizationId && organizationId !== key.organizationId) {
        throw new ForbiddenError('This API key belongs to another organization');
      }
      actor = {
        kind: 'api_key',
        apiKeyId: key.apiKeyId,
        scopes: key.scopes,
        organization: { id: key.organizationId, role: null, branchId: null },
      };
    } else if (bearer) {
      const claims = await verifyAccessToken(bearer, secret);
      const customer = claims ? null : await verifyCustomerToken(bearer, secret);
      const sessionId = claims?.sid ?? customer?.sid;
      const revoked = sessionId ? await auth.isSessionRevoked(sessionId) : false;
      if (customer && !revoked) {
        if (!customerMayCall(req.method, path)) {
          throw new ForbiddenError('Customer accounts can’t use this endpoint');
        }
        actor = {
          kind: 'customer',
          customerId: customer.sub,
          sessionId: customer.sid,
          email: customer.email,
          name: customer.name,
          organization: null,
        };
      } else if (claims && !revoked) {
        actor = {
          kind: 'user',
          userId: claims.sub,
          sessionId: claims.sid,
          email: claims.email,
          name: claims.name,
          emailVerified: claims.emailVerified,
          platformRole: claims.platformRole,
          organization: null,
        };
      } else if (!isPublic) {
        // The frontend refreshes its token on this and retries.
        throw new AppError(401, 'TOKEN_INVALID', 'Your session has expired. Sign in again.');
      }
    }

    if (!actor && !isPublic) throw new UnauthorizedError();
    if (
      isAdminRoute(path) &&
      !(actor?.kind === 'user' && actor.platformRole === 'platform_admin')
    ) {
      throw new ForbiddenError('Dishpatch staff only');
    }

    if (actor?.kind === 'user' && organizationId) {
      const membership = await auth.resolveMembership(actor.userId, organizationId);
      if (membership) {
        actor.organization = { id: organizationId, ...membership };
      } else if (actor.platformRole === 'platform_admin') {
        actor.organization = { id: organizationId, role: null, branchId: null };
      } else {
        throw new ForbiddenError('You are not a member of this organization');
      }
    }

    res.locals.actor = actor;
    next();
  };
}
