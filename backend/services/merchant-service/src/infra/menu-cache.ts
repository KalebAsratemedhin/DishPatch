import { cacheAside, cacheKey, invalidate, type Redis } from '@dishpatch/cache';

/** Cache-aside store for branch menus. Every catalog write drops the affected branches. */
export interface MenuCache {
  read<T>(branchId: string, load: () => Promise<T>): Promise<T>;
  forget(branchIds: string[]): Promise<void>;
}

/** Long enough to absorb traffic; writes invalidate explicitly, so freshness doesn't rely on it. */
const TTL_SECONDS = 600;

export const menuKey = (branchId: string) => cacheKey('merchant', 'menu', 'v3', branchId);

export function createRedisMenuCache(redis: Redis): MenuCache {
  return {
    read: (branchId, load) => cacheAside(redis, menuKey(branchId), TTL_SECONDS, load),
    forget: (branchIds) => invalidate(redis, ...branchIds.map(menuKey)),
  };
}
