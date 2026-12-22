import { cacheAside, cacheKey, sharedKeys, type Redis } from '@dishpatch/cache';
import { AppError, createInternalClient } from '@dishpatch/common';
import type { BranchLookup, Entitlements } from '@dishpatch/contracts';

/** What emails and reports need from merchant-service. */
export interface MerchantClient {
  /** Null when there is no such branch. Throws when merchant can't be reached (retried). */
  branch(branchId: string): Promise<BranchLookup | null>;
  /** What the restaurant's plan includes. Throws when merchant can't be reached. */
  entitlements(organizationId: string): Promise<Entitlements | null>;
}

export function createMerchantClient(options: {
  baseUrl: string;
  token: string;
  redis: Redis;
}): MerchantClient {
  // Merchant can be waking up on the free plan.
  const request = createInternalClient({ ...options, timeoutMs: 60_000 });
  const waiting = createInternalClient({ ...options, timeoutMs: 3_000 });
  return {
    branch: (branchId) =>
      cacheAside(options.redis, cacheKey('insights', 'branch', branchId), 300, () =>
        request<BranchLookup>(`/internal/branches/${branchId}`).catch((err: unknown) => {
          if (err instanceof AppError && err.status === 404) return null;
          throw err;
        }),
      ),
    // Someone is waiting for this one. The cache is the gateway's, which merchant clears.
    entitlements: (organizationId) =>
      cacheAside(options.redis, sharedKeys.entitlements(organizationId), 300, () =>
        waiting<Entitlements>(`/internal/entitlements/${organizationId}`).catch((err: unknown) => {
          if (err instanceof AppError && err.status === 404) return null;
          throw err;
        }),
      ),
  };
}
