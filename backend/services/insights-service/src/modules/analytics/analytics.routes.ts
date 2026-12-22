import { parseQuery, requireOrgRole, requirePlatformRole } from '@dishpatch/common';
import { opsReportQuery, reportQuery } from '@dishpatch/contracts';
import { Router } from 'express';
import type { Analytics } from './analytics.service.js';

/** For owners, and managers for their own branch. Mounted under /analytics. */
export function analyticsRoutes(analytics: Analytics) {
  const router = Router();
  router.get('/report', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    res.set('cache-control', 'no-store');
    res.json(await analytics.report(tenant, parseQuery(reportQuery, req.query)));
  });
  router.get('/export.csv', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    const query = parseQuery(reportQuery, req.query);
    const csv = await analytics.exportCsv(tenant, query);
    res
      .set('cache-control', 'no-store')
      .attachment(`dishpatch-${query.from}-to-${query.to}.csv`)
      .type('text/csv')
      .send(csv);
  });
  return router;
}

/** The whole platform. Mounted under /ops/analytics. */
export function opsAnalyticsRoutes(analytics: Analytics) {
  const router = Router();
  router.get('/report', async (req, res) => {
    requirePlatformRole(req, 'platform_admin', 'ops_dispatcher');
    res.set('cache-control', 'no-store');
    res.json(await analytics.opsReport(parseQuery(opsReportQuery, req.query)));
  });
  return router;
}
