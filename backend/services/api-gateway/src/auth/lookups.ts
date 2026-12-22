import { createHash } from 'node:crypto';
import { sharedKeys, type Redis } from '@dishpatch/cache';
import { AppError, createInternalClient, type Logger } from '@dishpatch/common';
import type { ApiKeyVerification, Entitlements, MembershipLookup } from '@dishpatch/contracts';
import type { GatewayAuth } from './authenticate.js';

const MEMBERSHIP_TTL_SECONDS = 60;
const API_KEY_TTL_SECONDS = 300;
const ENTITLEMENTS_TTL_SECONDS = 300;
const NONE = 'none';

export interface LookupOptions {
  redis: Redis;
  logger: Logger;
  jwtSecret: string;
  internalToken: string;
  identityUrl: string;
  merchantUrl: string;
}

/**
 * Read-through Redis cache around an internal lookup; negative answers are cached too (as
 * "none"). The owning service deletes the key when the answer changes.
 */
async function cached<T>(
  redis: Redis,
  key: string,
  ttlSeconds: number,
  load: () => Promise<T | null>,
): Promise<T | null> {
  try {
    const hit = await redis.get(key);
    if (hit !== null) return hit === NONE ? null : (JSON.parse(hit) as T);
  } catch {
    // Treat as a miss.
  }
  const value = await load();
  await redis
    .set(key, value === null ? NONE : JSON.stringify(value), 'EX', ttlSeconds)
    .catch(() => undefined);
  return value;
}

/** 404 / 401 from the owning service mean "no such thing"; anything else is an outage. */
async function orNull<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof AppError && (err.status === 404 || err.status === 401)) return null;
    throw err;
  }
}

/** The gateway's lookups, backed by Redis and the identity and merchant services. */
export function createGatewayAuth(options: LookupOptions): GatewayAuth {
  const { redis, logger } = options;
  // Free Render services can take up to a minute to wake.
  const identity = createInternalClient({
    baseUrl: options.identityUrl,
    token: options.internalToken,
    timeoutMs: 90_000,
  });
  const merchant = createInternalClient({
    baseUrl: options.merchantUrl,
    token: options.internalToken,
    timeoutMs: 90_000,
  });

  return {
    jwtSecret: options.jwtSecret,

    async isSessionRevoked(sessionId) {
      try {
        return (await redis.exists(sharedKeys.revokedSession(sessionId))) === 1;
      } catch (err) {
        // Fail open: a signed-out token stays usable at most until it expires (15 minutes).
        logger.warn({ err: err instanceof Error ? err.message : err }, 'Denylist unavailable');
        return false;
      }
    },

    verifyApiKey(key) {
      const keyHash = createHash('sha256').update(key).digest('hex');
      return cached(redis, sharedKeys.apiKey(keyHash), API_KEY_TTL_SECONDS, () =>
        orNull(
          identity<ApiKeyVerification>('/internal/api-keys/verify', {
            method: 'POST',
            body: { key },
          }),
        ),
      );
    },

    resolveMembership(userId, organizationId) {
      return cached(
        redis,
        sharedKeys.membership(userId, organizationId),
        MEMBERSHIP_TTL_SECONDS,
        () =>
          orNull(merchant<MembershipLookup>(`/internal/memberships/${userId}/${organizationId}`)),
      );
    },
  };
}

/**
 * What an organization's plan allows (merchant-service), or null when that can't be found out:
 * a plan limit is no reason to turn requests away.
 */
export function createEntitlementsLookup(
  options: Pick<LookupOptions, 'redis' | 'logger' | 'internalToken' | 'merchantUrl'>,
) {
  const merchant = createInternalClient({
    baseUrl: options.merchantUrl,
    token: options.internalToken,
    timeoutMs: 2_000,
  });
  return async (organizationId: string): Promise<Entitlements | null> => {
    try {
      return await cached(
        options.redis,
        sharedKeys.entitlements(organizationId),
        ENTITLEMENTS_TTL_SECONDS,
        () => orNull(merchant<Entitlements>(`/internal/entitlements/${organizationId}`)),
      );
    } catch (err) {
      options.logger.warn(
        { err: err instanceof Error ? err.message : err, organizationId },
        'Plan lookup failed',
      );
      return null;
    }
  };
}
