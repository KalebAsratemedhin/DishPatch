import { createHash, timingSafeEqual } from 'node:crypto';
import {
  idParam,
  NotFoundError,
  parseQuery,
  requireOrgRole,
  requirePlatformRole,
  requireUser,
  validateBody,
  visibleBranchId,
} from '@dishpatch/common';
import {
  emailPreviewBody,
  listMessagesQuery,
  notificationSettingsBody,
} from '@dishpatch/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { FeedScope } from './alerts.js';
import type { Notifications } from './notifications.service.js';

const ALL = ['org_owner', 'branch_manager', 'branch_staff'] as const;

/** For a restaurant's members. Mounted under /notifications. */
export function notificationsRoutes(notifications: Notifications) {
  const router = Router();

  const feedOf = (req: Request): { userId: string; scope: FeedScope } => {
    const tenant = requireOrgRole(req, ...ALL);
    const branchId = visibleBranchId(tenant);
    return {
      userId: requireUser(req).userId,
      scope: { organizationId: tenant.organization.id, ...(branchId ? { branchId } : {}) },
    };
  };
  router.get('/feed', async (req, res) => {
    const { userId, scope } = feedOf(req);
    res.set('cache-control', 'no-store').json(await notifications.feed(userId, scope));
  });
  router.post('/feed/read', async (req, res) => {
    const { userId, scope } = feedOf(req);
    await notifications.markRead(userId, scope);
    res.status(204).end();
  });

  router.get('/settings', async (req, res) => {
    res.json(await notifications.settings(requireOrgRole(req, 'org_owner')));
  });
  router.put('/settings', validateBody(notificationSettingsBody), async (req, res) => {
    res.json(await notifications.setSettings(requireOrgRole(req, 'org_owner'), req.body));
  });
  router.post('/preview', validateBody(emailPreviewBody), (req, res) => {
    requireOrgRole(req, 'org_owner');
    res.json(notifications.preview(req.body));
  });

  router.get('/messages', async (req, res) => {
    const tenant = requireOrgRole(req, ...ALL);
    res.set('cache-control', 'no-store');
    res.json(await notifications.messages(tenant, parseQuery(listMessagesQuery, req.query)));
  });
  router.post('/messages/:id/resend', async (req, res) => {
    const tenant = requireOrgRole(req, ...ALL);
    res.json(await notifications.resend(tenant, idParam(req.params.id, 'Email not found')));
  });
  return router;
}

/** Mounted under /ops/notifications. */
export function opsNotificationsRoutes(notifications: Notifications) {
  const router = Router();
  const ops = (req: Request) => requirePlatformRole(req, 'platform_admin', 'ops_dispatcher').userId;

  router.get('/feed', async (req, res) => {
    res.set('cache-control', 'no-store').json(await notifications.feed(ops(req), 'ops'));
  });
  router.post('/feed/read', async (req, res) => {
    await notifications.markRead(ops(req), 'ops');
    res.status(204).end();
  });
  return router;
}

const brevoEvent = z.object({
  event: z.string(),
  'message-id': z.string(),
  reason: z.string().nullish(),
});
const BOUNCES = new Set(['hard_bounce', 'soft_bounce', 'blocked', 'invalid_email', 'error']);

const sameSecret = (a: string, b: string) => {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
};

/** Brevo reports what became of emails. Public: the secret in the address is the permission. */
export function webhookRoutes(notifications: Notifications) {
  const router = Router();
  router.post('/brevo/:secret', async (req, res) => {
    const secret = notifications.webhookSecret;
    if (!secret || !sameSecret(req.params.secret, secret)) throw new NotFoundError();
    for (const item of Array.isArray(req.body) ? req.body : [req.body]) {
      // Events we don't use (opens, clicks…) are acknowledged, or Brevo would keep resending them.
      const parsed = brevoEvent.safeParse(item);
      if (!parsed.success) continue;
      const { event, reason, 'message-id': id } = parsed.data;
      if (event === 'delivered') await notifications.report(id, 'delivered', null);
      else if (BOUNCES.has(event)) await notifications.report(id, 'bounced', reason ?? null);
    }
    res.status(204).end();
  });
  return router;
}
