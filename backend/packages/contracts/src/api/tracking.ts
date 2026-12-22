import type { DeliveryStatus } from './dispatch.js';
import type { Vehicle } from './logistics.js';
import type { GeoPoint } from './organization.js';

// ---------------------------------------------------------------------------------------------
// Live tracking: what anyone holding a delivery's tracking link can see. No phone numbers but the
// restaurant's, no address, and the courier's position only while they are on this delivery.
// ---------------------------------------------------------------------------------------------

export interface CourierPosition extends GeoPoint {
  /** When the courier's phone last reported it. */
  at: string;
}

export interface DeliveryTracking {
  orderNumber: number;
  restaurant: { name: string; phone: string | null; location: GeoPoint };
  dropoff: GeoPoint;
  status: DeliveryStatus;
  /** The restaurant is delivering it itself: there is no courier to follow. */
  selfDelivery: boolean;
  /** When the kitchen expects the food to be ready. */
  readyAt: string;
  /** First name only. */
  courier: { name: string; vehicle: Vehicle } | null;
  position: CourierPosition | null;
  pickupEtaAt: string | null;
  dropoffEtaAt: string | null;
  /** The latest time each status was reached, in order. */
  timeline: { status: DeliveryStatus; at: string }[];
}

/** `event: tracking` on the tracking stream: the whole view, on connecting and on every change. */
export type TrackingEvent = DeliveryTracking;
/** `event: position` on the tracking stream: the courier moved. */
export type TrackingPositionEvent = CourierPosition;

/** Where the courier went on a delivery (ops only). */
export interface DeliveryTrail {
  points: CourierPosition[];
}
