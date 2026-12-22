import { parseQuery } from '@dishpatch/common';
import {
  analyticsPageQuery,
  type AnalyticsDelivery,
  type AnalyticsPage,
  type AnalyticsShift,
} from '@dishpatch/contracts';
import type { Express } from 'express';
import type { Db } from '../infra/db.js';

const zone = { select: { id: true, name: true, timezone: true } } as const;

/** Deliveries and shifts worked, page by page, for insights-service's one-time import. */
export function mountAnalyticsExport(app: Express, db: Db) {
  app.get('/internal/analytics/deliveries', async (req, res) => {
    const { after, limit } = parseQuery(analyticsPageQuery, req.query);
    const rows = await db.delivery.findMany({
      where: after ? { id: { gt: after } } : {},
      orderBy: { id: 'asc' },
      take: limit,
      include: {
        zone,
        history: { where: { toStatus: 'failed' }, select: { at: true }, take: 1 },
      },
    });
    const page: AnalyticsPage<AnalyticsDelivery> = {
      next: rows.length === limit ? rows.at(-1)!.id : null,
      rows: rows.map((d) => ({
        orderId: d.orderId,
        organizationId: d.organizationId,
        branchId: d.branchId,
        zone: d.zone,
        courierId: d.courierId,
        assignedAt: d.assignedAt?.toISOString() ?? null,
        endedAt: (d.deliveredAt ?? d.history[0]?.at)?.toISOString() ?? null,
        delivered: d.status === 'delivered',
        unassigned: d.unassignableAt !== null,
      })),
    };
    res.json(page);
  });

  app.get('/internal/analytics/shifts', async (req, res) => {
    const { after, limit } = parseQuery(analyticsPageQuery, req.query);
    const rows = await db.shiftAssignment.findMany({
      where: { clockedInAt: { not: null }, ...(after ? { id: { gt: after } } : {}) },
      orderBy: { id: 'asc' },
      take: limit,
      include: { shift: { include: { zone } } },
    });
    const page: AnalyticsPage<AnalyticsShift> = {
      next: rows.length === limit ? rows.at(-1)!.id : null,
      rows: rows.map((a) => ({
        shiftId: a.shiftId,
        courierId: a.courierId,
        zone: a.shift.zone,
        startedAt: a.clockedInAt!.toISOString(),
        endedAt: a.clockedOutAt?.toISOString() ?? null,
      })),
    };
    res.json(page);
  });
}
