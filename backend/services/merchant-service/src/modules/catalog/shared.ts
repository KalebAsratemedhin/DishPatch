import type { Prisma } from '../../generated/prisma/client.js';
import { SERVICE } from '../../service.js';
import type { CatalogDeps } from './deps.js';
import { DEFAULT_CURRENCY } from './mappers.js';

export type Tx = Prisma.TransactionClient;

export const eventMeta = (organizationId: string) => ({
  producer: SERVICE,
  tenantId: organizationId,
});

/** Where an organization's uploads go; items may only use images from there. */
export const imageFolder = (organizationId: string) => `dishpatch/menu/${organizationId}`;

/** Moves the catalog to its next version (creating it on first use). */
export async function nextVersion(tx: Tx, organizationId: string) {
  return tx.catalog.upsert({
    where: { organizationId },
    create: { organizationId, currency: DEFAULT_CURRENCY, version: 1 },
    update: { version: { increment: 1 } },
  });
}

/**
 * Drops cached menus after a committed write. Failures are logged, not thrown: the write stands,
 * and the cache TTL bounds how long a stale menu can live.
 */
export function forgetMenus({ menuCache, branches, logger }: CatalogDeps) {
  return {
    async organization(organizationId: string) {
      try {
        await menuCache.forget(await branches.idsOf(organizationId));
      } catch (err) {
        logger.warn({ err, organizationId }, 'Could not drop cached menus');
      }
    },
    async branch(branchId: string) {
      try {
        await menuCache.forget([branchId]);
      } catch (err) {
        logger.warn({ err, branchId }, 'Could not drop a cached menu');
      }
    },
  };
}
