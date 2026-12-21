import { z } from 'zod';
import type { Address, GeoPoint } from './organization.js';

/** A place found by address search or by its map position. */
export interface GeocodeResult {
  /** Full display name, e.g. "10 Greek Street, Soho, London W1D 4DH, United Kingdom". */
  label: string;
  address: Address;
  location: GeoPoint;
}

/**
 * Address search. Run on an explicit search (Enter or a button), never per keystroke: the public
 * OpenStreetMap geocoder doesn't allow autocomplete.
 */
export const geocodeSearchQuery = z.object({
  q: z.string().trim().min(3, 'Type at least 3 characters').max(200),
});

export const reverseGeocodeQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});
