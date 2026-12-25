import { parseQuery } from '@dishpatch/common';
import {
  analyticsPageQuery,
  type AnalyticsOrder,
  type AnalyticsPage,
  type OrderStatus,
} from '@dishpatch/contracts';
import type { Express } from 'express';
import type { Db } from '../../infra/db.js';

/** Every order's facts, page by page, for insights-service's one-time import. */
export function mountAnalyticsExport(app: Express, db: Db) {
  app.get('/internal/analytics/orders', async (req, res) => {
    const { after, limit } = parseQuery(analyticsPageQuery, req.query);
    const rows = await db.order.findMany({
      where: {
        ...(after ? { id: { gt: after } } : {}),
        // Never paid: the restaurant never had these.
        paymentStatus: { notIn: ['pending', 'expired'] },
      },
      orderBy: { id: 'asc' },
      take: limit,
      include: {
        review: { select: { rating: true, updatedAt: true } },
        history: { select: { toStatus: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    const page: AnalyticsPage<AnalyticsOrder> = {
      next: rows.length === limit ? rows.at(-1)!.id : null,
      rows: rows.map((o) => {
        // The first time: a prep-time change is recorded as another "accepted".
        const reached = (status: OrderStatus) =>
          o.history.find((h) => h.toStatus === status)?.createdAt.toISOString() ?? null;
        return {
          orderId: o.id,
          organizationId: o.organizationId,
          branchId: o.branchId,
          channel: o.channel,
          fulfillment: o.fulfillment,
          status: o.status,
          currency: o.currency,
          // The restaurant's sales: the delivery fee isn't theirs.
          totalMinor: o.subtotalMinor,
          createdAt: o.createdAt.toISOString(),
          acceptedAt: o.acceptedAt?.toISOString() ?? null,
          promisedReadyAt: o.acceptedAt
            ? new Date(o.acceptedAt.getTime() + o.prepTimeMinutes * 60_000).toISOString()
            : null,
          readyAt: reached('ready_for_pickup'),
          completedAt: reached(o.fulfillment === 'pickup' ? 'picked_up' : 'delivered'),
          rating: o.review?.rating ?? null,
          ratedAt: o.review?.updatedAt.toISOString() ?? null,
        };
      }),
    };
    res.json(page);
  });
}
