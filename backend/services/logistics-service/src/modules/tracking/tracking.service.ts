import type { DeliveryTracking, DeliveryTrail, locationBody } from '@dishpatch/contracts';
import type { z } from 'zod';
import type { LiveUpdate } from '../../infra/live.js';
import type { TrackingDeps } from './deps.js';
import { createTrail } from './trail.js';

export function createTracking({
  db,
  dispatch,
  live,
  locations,
  logger,
  now = () => new Date(),
}: TrackingDeps) {
  const trail = createTrail(db, logger);
  /** ETA recalculations under way (they may wait for the road router, so couriers don't). */
  const pending = new Set<Promise<void>>();

  async function follow(token: string): Promise<{ deliveryId: string; view: DeliveryTracking }> {
    const { deliveryId, courierId, view } = await dispatch.forTracking(token);
    const at = courierId ? (await locations.get([courierId], now())).get(courierId) : undefined;
    return {
      deliveryId,
      view: {
        ...view,
        position: at ? { lat: at.lat, lng: at.lng, at: at.at.toISOString() } : null,
      },
    };
  }

  return {
    /** A courier's phone reports where it is: for dispatch, and for whoever follows their job. */
    async record(userId: string, body: z.output<typeof locationBody>): Promise<void> {
      const at = now();
      const point = { lat: body.lat, lng: body.lng };
      const deliveryId = await dispatch.shareLocation(userId, point, at);
      if (!deliveryId) return;
      trail.add(deliveryId, point, at);
      await live
        .publish(deliveryId, { type: 'position', position: { ...point, at: at.toISOString() } })
        .catch((err: unknown) => logger.warn({ err, deliveryId }, 'Live position push failed'));
      const eta: Promise<void> = dispatch
        .refreshEta(deliveryId, point, at)
        .catch((err: unknown) => logger.warn({ err, deliveryId }, 'ETA update failed'))
        .finally(() => pending.delete(eta));
      pending.add(eta);
    },

    /** What the holder of a tracking link sees now. Throws when the link is unknown or expired. */
    follow,

    subscribe: (deliveryId: string, listener: (update: LiveUpdate) => void) =>
      live.subscribe(deliveryId, listener),

    async trailOf(deliveryId: string): Promise<DeliveryTrail> {
      const rows = await db.trailPoint.findMany({
        where: { deliveryId },
        orderBy: { at: 'asc' },
        take: 2000,
      });
      return {
        points: rows.map((r) => ({ lat: r.lat, lng: r.lng, at: r.at.toISOString() })),
      };
    },

    flush: () => trail.flush(),
    clean: () => trail.clean(now()),
    /** Resolves when the ETA recalculations started so far are done. */
    settle: async () => void (await Promise.all(pending)),
  };
}

export type Tracking = ReturnType<typeof createTracking>;
