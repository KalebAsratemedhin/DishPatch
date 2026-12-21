import { cacheAside, cacheKey, type Redis } from '@dishpatch/cache';
import { AppError, createInternalClient } from '@dishpatch/common';
import type { BranchLookup } from '@dishpatch/contracts';

/** What dispatch asks merchant-service: where a restaurant is, to send couriers there. */
export interface MerchantClient {
  /** Null when there is no such branch. Throws when merchant can't be reached (retried). */
  branch(branchId: string): Promise<BranchLookup | null>;
}

export function createMerchantClient(options: {
  baseUrl: string;
  token: string;
  redis: Redis;
}): MerchantClient {
  // Merchant can be waking up on the free plan.
  const request = createInternalClient({ ...options, timeoutMs: 60_000 });
  return {
    branch: (branchId) =>
      cacheAside(options.redis, cacheKey('logistics', 'branch', branchId), 300, () =>
        request<BranchLookup>(`/internal/branches/${branchId}`).catch((err: unknown) => {
          if (err instanceof AppError && err.status === 404) return null;
          throw err;
        }),
      ),
  };
}
