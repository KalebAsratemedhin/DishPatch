import { cacheAside, cacheKey, type Redis } from '@dishpatch/cache';
import { AppError, createInternalClient } from '@dishpatch/common';
import type {
  Address,
  BranchLookup,
  CartBody,
  CartValidation,
  GeoPoint,
} from '@dishpatch/contracts';

/** What order-service asks merchant-service (its /internal endpoints). */
export interface MerchantClient {
  /** Null when there is no such branch. */
  branch(branchId: string): Promise<BranchLookup | null>;
  validateCart(cart: CartBody): Promise<CartValidation>;
  /** Through merchant's shared Nominatim queue and cache; null when not found. */
  geocode(address: Address): Promise<GeoPoint | null>;
}

/** A branch's tenant and place hardly ever change: a short cache saves a call per request. */
const BRANCH_TTL_SECONDS = 60;

export function createMerchantClient(options: {
  baseUrl: string;
  token: string;
  redis: Redis;
}): MerchantClient {
  const request = createInternalClient({ baseUrl: options.baseUrl, token: options.token });
  // Merchant can be waking up on the free plan; geocoding may queue behind other lookups.
  const slow = createInternalClient({ ...options, timeoutMs: 60_000 });

  return {
    branch: (branchId) =>
      cacheAside(options.redis, cacheKey('order', 'branch', branchId), BRANCH_TTL_SECONDS, () =>
        request<BranchLookup>(`/internal/branches/${branchId}`).catch((err: unknown) => {
          if (err instanceof AppError && err.status === 404) return null;
          throw err;
        }),
      ),
    validateCart: (cart) =>
      request<CartValidation>('/internal/carts/validate', { body: cart }).catch((err: unknown) => {
        if (err instanceof AppError && err.status === 404) {
          throw new AppError(404, 'NOT_FOUND', 'Branch not found');
        }
        throw err;
      }),
    geocode: async (address) =>
      (await slow<{ location: GeoPoint | null }>('/internal/geocoding/geocode', { body: address }))
        .location,
  };
}
