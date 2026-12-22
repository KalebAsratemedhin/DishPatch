import { AppError } from '@dishpatch/common';
import type { Address, GeocodeResult, GeoPoint } from '@dishpatch/contracts';
import type { Geocoder } from '../../infra/geocoder.js';

/** Caps each user's lookups: the public geocoder is shared by everyone. */
export interface LookupLimiter {
  allow(userId: string): Promise<boolean>;
}

export interface GeocodingDeps {
  geocoder: Geocoder;
  lookupLimiter: LookupLimiter;
}

class TooManyLookupsError extends AppError {
  constructor() {
    super(429, 'TOO_MANY_LOOKUPS', 'Too many address lookups. Wait a minute and try again.');
  }
}

/** Address search and reverse lookup for placing a branch on the map. */
export function createGeocodingService({ geocoder, lookupLimiter }: GeocodingDeps) {
  /** Signed-in callers are limited per user; public callers (null) per IP, at the gateway. */
  async function checkLimit(userId: string | null) {
    if (userId && !(await lookupLimiter.allow(userId))) throw new TooManyLookupsError();
  }

  return {
    /** For other services (no per-user limit; the shared queue still throttles). */
    geocode: (address: Address) => geocoder.geocode(address),

    async search(
      userId: string | null,
      query: string,
      language?: string,
    ): Promise<GeocodeResult[]> {
      await checkLimit(userId);
      return geocoder.search(query, { limit: 5, language });
    },

    async reverse(userId: string | null, point: GeoPoint, language?: string) {
      await checkLimit(userId);
      return geocoder.reverse(point, { language });
    },
  };
}

export type GeocodingService = ReturnType<typeof createGeocodingService>;
