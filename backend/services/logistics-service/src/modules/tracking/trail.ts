import type { Logger } from '@dishpatch/common';
import type { GeoPoint } from '@dishpatch/contracts';
import type { Db } from '../../infra/db.js';
import { distanceKm } from '../../infra/geo.js';

/** A sample is kept when the courier moved this far, or this long after the last one. */
const MIN_METRES = 25;
const MAX_GAP_MS = 60_000;
/** Samples kept in memory while the database is unreachable; the oldest go first. */
const MAX_BUFFERED = 5000;
const RETENTION_MS = 30 * 24 * 60 * 60_000;

interface Sample extends GeoPoint {
  deliveryId: string;
  at: Date;
}

/** Where couriers went on each delivery: thinned out, and written in batches. */
export function createTrail(db: Db, logger: Logger) {
  let buffer: Sample[] = [];
  const last = new Map<string, Sample>();

  async function flush(): Promise<void> {
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    try {
      await db.trailPoint.createMany({ data: batch });
    } catch (err) {
      logger.warn({ err, samples: batch.length }, 'Saving trail samples failed, will retry');
      buffer = [...batch, ...buffer].slice(-MAX_BUFFERED);
    }
  }

  return {
    add(deliveryId: string, point: GeoPoint, at: Date) {
      const previous = last.get(deliveryId);
      if (
        previous &&
        distanceKm(previous, point) * 1000 < MIN_METRES &&
        at.getTime() - previous.at.getTime() < MAX_GAP_MS
      ) {
        return;
      }
      const sample = { deliveryId, lat: point.lat, lng: point.lng, at };
      last.set(deliveryId, sample);
      buffer.push(sample);
    },

    flush,

    /** Forgets finished deliveries, and deletes old trails (they are personal data). */
    async clean(now: Date): Promise<void> {
      for (const [id, sample] of last) {
        if (now.getTime() - sample.at.getTime() > 10 * 60_000) last.delete(id);
      }
      await db.trailPoint.deleteMany({
        where: { at: { lt: new Date(now.getTime() - RETENTION_MS) } },
      });
    },
  };
}
