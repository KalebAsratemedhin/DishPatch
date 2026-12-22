const PREFIX = 'dishpatch';

/** Builds namespaced keys: cacheKey('merchant', 'menu', branchId) → "dishpatch:merchant:menu:<id>". */
export function cacheKey(...parts: Array<string | number>): string {
  return [PREFIX, ...parts].join(':');
}

/**
 * Keys shared between services (one Redis for all of them). Each names its writer and readers so
 * changes stay in step.
 */
export const sharedKeys = {
  /** Set by identity on sign-out / password reset; checked by the gateway on every request. */
  revokedSession: (sessionId: string) => cacheKey('identity', 'revoked-session', sessionId),
  /** Cached by the gateway; deleted by merchant whenever the membership changes. */
  membership: (userId: string, organizationId: string) =>
    cacheKey('gateway', 'membership', userId, organizationId),
  /** Cached by the gateway; deleted by merchant when the plan or its payment status changes. */
  entitlements: (organizationId: string) => cacheKey('merchant', 'entitlements', organizationId),
  /** Cached by the gateway (by SHA-256 of the key); deleted by identity when the key is revoked. */
  apiKey: (keyHash: string) => cacheKey('gateway', 'api-key', keyHash),
} as const;
