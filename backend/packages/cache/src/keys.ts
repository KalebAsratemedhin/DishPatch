const PREFIX = 'dishpatch';

/** Builds namespaced keys: cacheKey('merchant', 'menu', branchId) → "dishpatch:merchant:menu:<id>". */
export function cacheKey(...parts: Array<string | number>): string {
  return [PREFIX, ...parts].join(':');
}
