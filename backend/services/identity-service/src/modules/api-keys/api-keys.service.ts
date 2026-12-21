import { NotFoundError, type Tenant } from '@dishpatch/common';
import type {
  ApiKeyScope,
  ApiKeySummary,
  ApiKeyVerification,
  CreatedApiKey,
  createApiKeyBody,
  UserActor,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { ApiKey } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';
import { generateApiKey, parseApiKey, sameHash } from './keys.js';

export type CreateApiKeyInput = z.output<typeof createApiKeyBody>;

/** Removes a revoked key from the gateway's cache so it stops working at once. */
export interface ApiKeyCache {
  forget(keyHash: string): Promise<void>;
}

/** lastUsedAt is only written once an hour, so verifying a key rarely writes. */
const LAST_USED_RESOLUTION_MS = 60 * 60_000;

const toSummary = (key: ApiKey): ApiKeySummary => ({
  id: key.id,
  name: key.name,
  prefix: `dpk_${key.prefix}`,
  scopes: key.scopes as ApiKeyScope[],
  createdAt: key.createdAt.toISOString(),
  lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
});

/** An organization's API keys for its own systems; the full key is shown once, at creation. */
export function createApiKeysService(db: Db, cache: ApiKeyCache) {
  return {
    async list(tenant: Tenant): Promise<ApiKeySummary[]> {
      const keys = await db.apiKey.findMany({
        where: { organizationId: tenant.organization.id, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      return keys.map(toSummary);
    },

    async create(
      tenant: Tenant & { actor: UserActor },
      input: CreateApiKeyInput,
    ): Promise<CreatedApiKey> {
      const generated = generateApiKey();
      const key = await db.apiKey.create({
        data: {
          organizationId: tenant.organization.id,
          name: input.name,
          prefix: generated.prefix,
          keyHash: generated.keyHash,
          scopes: [...new Set(input.scopes)],
          createdById: tenant.actor.userId,
        },
      });
      return { ...toSummary(key), key: generated.key };
    },

    async revoke(tenant: Tenant, id: string): Promise<void> {
      const key = await db.apiKey.findFirst({
        where: { id, organizationId: tenant.organization.id, revokedAt: null },
      });
      if (!key) throw new NotFoundError('API key not found');
      await db.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
      await cache.forget(key.keyHash);
    },

    /** Resolves a presented key, or null when it is malformed, unknown or revoked. */
    async verify(presented: string): Promise<ApiKeyVerification | null> {
      const parsed = parseApiKey(presented);
      const key = parsed ? await db.apiKey.findUnique({ where: { prefix: parsed.prefix } }) : null;
      if (!parsed || !key || key.revokedAt || !sameHash(key.keyHash, parsed.keyHash)) return null;
      if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
        await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
      }
      return {
        apiKeyId: key.id,
        organizationId: key.organizationId,
        scopes: key.scopes as ApiKeyScope[],
      };
    },
  };
}

export type ApiKeysService = ReturnType<typeof createApiKeysService>;
