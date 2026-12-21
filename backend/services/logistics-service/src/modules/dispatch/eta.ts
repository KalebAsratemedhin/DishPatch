import type { Vehicle } from '@dishpatch/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Leg } from '../../infra/routing.js';
import { utcToZoned } from '../workforce/time.js';

type Client = Prisma.TransactionClient;

/** Without a road route: straight line × detour, at a typical city speed. */
const SPEED_KMH: Record<Vehicle, number> = {
  bicycle: 14,
  e_bike: 18,
  scooter: 24,
  motorbike: 28,
  car: 24,
};
const DETOUR = 1.35;

/** Routing answers by car; other vehicles relative to that. */
const VEHICLE_FACTOR: Record<Vehicle, number> = {
  bicycle: 1.6,
  e_bike: 1.3,
  scooter: 1.1,
  motorbike: 1,
  car: 1.05,
};

/** Travel time before the zone's correction. */
export function baseSeconds(leg: Leg | null, straightKm: number, vehicle: Vehicle): number {
  if (leg) return Math.round(leg.seconds * VEHICLE_FACTOR[vehicle]);
  return Math.round(((straightKm * DETOUR) / SPEED_KMH[vehicle]) * 3600);
}

const localHour = (at: Date, timeZone: string) => Number(utcToZoned(at, timeZone).time.slice(0, 2));

/** How much slower (or faster) trips in this zone at this hour have been than estimated. */
export async function zoneFactor(
  db: Client,
  zone: { id: string; timezone: string } | null,
  at: Date,
): Promise<number> {
  if (!zone) return 1;
  const row = await db.etaFactor.findUnique({
    where: { zoneId_hour: { zoneId: zone.id, hour: localHour(at, zone.timezone) } },
  });
  return row?.factor ?? 1;
}

const ALPHA = 0.2;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Folds a finished trip into the zone's factor for that hour (moving average, bounded). */
export async function learnFactor(
  tx: Client,
  zone: { id: string; timezone: string },
  at: Date,
  estimatedSeconds: number,
  actualSeconds: number,
) {
  // Very short trips and outliers (forgot to tap "delivered") say little.
  if (estimatedSeconds < 120 || actualSeconds <= 0) return;
  const ratio = clamp(actualSeconds / estimatedSeconds, 0.5, 3);
  const hour = localHour(at, zone.timezone);
  const row = await tx.etaFactor.findUnique({ where: { zoneId_hour: { zoneId: zone.id, hour } } });
  const factor = clamp((row?.factor ?? 1) * (1 - ALPHA) + ratio * ALPHA, 0.6, 2.5);
  await tx.etaFactor.upsert({
    where: { zoneId_hour: { zoneId: zone.id, hour } },
    create: { zoneId: zone.id, hour, factor, samples: 1 },
    update: { factor, samples: { increment: 1 } },
  });
}
