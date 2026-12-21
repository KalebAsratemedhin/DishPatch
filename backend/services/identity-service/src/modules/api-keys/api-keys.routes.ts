import { idParam, requireOrgRole, requireUser, validateBody } from '@dishpatch/common';
import { createApiKeyBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { ApiKeysService } from './api-keys.service.js';

/** Organization owners manage their organization's API keys. */
export function apiKeysRoutes(apiKeys: ApiKeysService) {
  const router = Router();

  router.get('/api-keys', async (req, res) => {
    res.json(await apiKeys.list(requireOrgRole(req, 'org_owner')));
  });

  router.post('/api-keys', validateBody(createApiKeyBody), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    const actor = requireUser(req);
    res.status(201).json(await apiKeys.create({ ...tenant, actor }, req.body));
  });

  router.delete('/api-keys/:id', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    await apiKeys.revoke(tenant, idParam(req.params.id, 'API key not found'));
    res.status(204).end();
  });

  return router;
}
