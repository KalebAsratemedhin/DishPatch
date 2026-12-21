import { UnauthorizedError, validateBody } from '@dishpatch/common';
import { Router } from 'express';
import { z } from 'zod';
import type { ApiKeysService } from './api-keys.service.js';

/** Called by the gateway (it never forwards /internal from outside). */
export function apiKeysInternalRoutes(apiKeys: ApiKeysService) {
  const router = Router();

  router.post('/api-keys/verify', validateBody(z.object({ key: z.string() })), async (req, res) => {
    const verified = await apiKeys.verify(req.body.key);
    if (!verified) throw new UnauthorizedError('Invalid API key');
    res.json(verified);
  });

  return router;
}
