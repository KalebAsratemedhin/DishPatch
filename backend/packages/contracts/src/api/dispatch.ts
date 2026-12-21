import { z } from 'zod';
import type { Availability, Vehicle } from './logistics.js';
import type { GeoPoint } from './organization.js';

// ---------------------------------------------------------------------------------------------
// Deliveries: one per accepted delivery order, offered to couriers until one takes it.
// ---------------------------------------------------------------------------------------------

export const DELIVERY_STATUSES = [
  'pending_assignment',
  'assigned',
  'courier_at_pickup',
  'picked_up',
  'courier_at_dropoff',
  'delivered',
  'failed',
  'cancelled',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** A courier is on it. */
export const ACTIVE_DELIVERY_STATUSES = [
  'assigned',
  'courier_at_pickup',
  'picked_up',
  'courier_at_dropoff',
] as const satisfies readonly DeliveryStatus[];

/** Before the food leaves the restaurant: the job can still move to another courier. */
export const REASSIGNABLE_DELIVERY_STATUSES = [
  'pending_assignment',
  'assigned',
  'courier_at_pickup',
] as const satisfies readonly DeliveryStatus[];

export const FAILURE_REASONS = [
  'customer_unreachable',
  'address_not_found',
  'refused',
  'unsafe',
  'other',
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export const OFFER_STATUSES = ['pending', 'accepted', 'declined', 'expired', 'withdrawn'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export interface DeliveryAddressLine {
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string | null;
  country: string;
}

export interface DeliveryPlace {
  /** The restaurant (and branch), or the customer. */
  name: string;
  address: DeliveryAddressLine;
  location: GeoPoint;
  phone: string | null;
  /** Drop-off only: what the customer wrote ("ring twice"). */
  instructions: string | null;
}

export interface DeliveryCourier {
  id: string;
  name: string;
  phone: string;
  vehicle: Vehicle;
}

export interface Delivery {
  id: string;
  orderId: string;
  orderNumber: number;
  organizationId: string;
  branchId: string;
  status: DeliveryStatus;
  zone: { id: string; name: string } | null;
  restaurantName: string;
  pickup: DeliveryPlace;
  dropoff: DeliveryPlace;
  itemCount: number;
  /** Straight-line pickup → drop-off. */
  distanceKm: number;
  /** When the kitchen expects the food to be ready. */
  readyAt: string;
  courier: DeliveryCourier | null;
  /** While an offer is out. */
  offer: { courierId: string; courierName: string; expiresAt: string } | null;
  /** Offers made so far. */
  attempts: number;
  pickupEtaAt: string | null;
  dropoffEtaAt: string | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  /** No courier found in time (still being offered). */
  unassignableSince: string | null;
  failure: { reason: FailureReason; note: string | null } | null;
  hasProof: boolean;
  createdAt: string;
}

export interface DeliveryHistoryEntry {
  from: DeliveryStatus | null;
  to: DeliveryStatus;
  at: string;
  by: string | null;
  note: string | null;
}

export interface DeliveryOfferRecord {
  courierId: string;
  courierName: string;
  status: OfferStatus;
  offeredAt: string;
  respondedAt: string | null;
  etaMinutes: number | null;
  score: number;
}

export interface DeliveryDetail extends Delivery {
  history: DeliveryHistoryEntry[];
  offers: DeliveryOfferRecord[];
}

// ---------------------------------------------------------------------------------------------
// The courier's side.
// ---------------------------------------------------------------------------------------------

/** A job offered to the courier: enough to decide, without the customer's details. */
export interface CourierOffer {
  id: string;
  deliveryId: string;
  expiresAt: string;
  restaurantName: string;
  pickup: DeliveryPlace;
  /** The drop-off's area, e.g. "Camden, NW1". */
  dropoffArea: string;
  pickupEtaMinutes: number | null;
  tripKm: number;
  itemCount: number;
  readyAt: string;
}

export interface CourierJob {
  id: string;
  status: DeliveryStatus;
  orderNumber: number;
  restaurantName: string;
  pickup: DeliveryPlace;
  dropoff: DeliveryPlace;
  itemCount: number;
  readyAt: string;
  pickupEtaAt: string | null;
  dropoffEtaAt: string | null;
  /** A photo is needed to complete (when uploads are available). */
  proofRequired: boolean;
}

export interface CourierWork {
  availability: Availability;
  offer: CourierOffer | null;
  job: CourierJob | null;
  /** The courier's last shared location is recent. */
  located: boolean;
}

export const locationBody = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Metres. */
  accuracy: z.number().min(0).max(100_000).optional(),
});
export type LocationBody = z.input<typeof locationBody>;

export const proofBody = z.object({
  publicId: z.string().min(1).max(300),
  format: z.string().min(1).max(20),
  resourceType: z.enum(['image', 'raw']),
});

export const completeDeliveryBody = z.object({
  proof: proofBody.nullish(),
  note: z.string().trim().max(300).nullish(),
});
export type CompleteDeliveryBody = z.input<typeof completeDeliveryBody>;

export const failDeliveryBody = z.object({
  reason: z.enum(FAILURE_REASONS),
  note: z.string().trim().max(300).nullish(),
});
export type FailDeliveryBody = z.input<typeof failDeliveryBody>;

export const releaseDeliveryBody = z.object({
  note: z.string().trim().max(300).nullish(),
});

// ---------------------------------------------------------------------------------------------
// Ops: the dispatch board.
// ---------------------------------------------------------------------------------------------

export interface DispatchCourier {
  id: string;
  name: string;
  phone: string;
  vehicle: Vehicle;
  zone: { id: string; name: string };
  availability: Availability;
  location: (GeoPoint & { at: string }) | null;
  /** The delivery they're on. */
  deliveryId: string | null;
  /** Offered a job right now. */
  offeredDeliveryId: string | null;
  shiftEndsAt: string | null;
}

export interface DispatchBoard {
  /** Waiting for a courier (being offered, or not yet due). */
  unassigned: Delivery[];
  /** A courier is on it. */
  active: Delivery[];
  /** Delivered, failed or cancelled in the last 3 hours. */
  recent: Delivery[];
  /** Clocked in now. */
  couriers: DispatchCourier[];
}

export const dispatchBoardQuery = z.object({ zoneId: z.uuid().optional() });

export interface DispatchCandidate {
  courierId: string;
  name: string;
  vehicle: Vehicle;
  availability: Availability;
  /** Null without a recent location. */
  distanceKm: number | null;
  etaMinutes: number | null;
  /** 0–1, higher is better; null when not eligible. */
  score: number | null;
  /** Why auto-dispatch would skip them (ops can still assign). */
  blocker: string | null;
}

export const assignDeliveryBody = z.object({ courierId: z.uuid() });

const weight = z.number().min(0).max(10);
export const dispatchSettingsBody = z.object({
  weights: z.object({
    /** Closer (by travel time) to the restaurant. */
    eta: weight,
    /** Arrives close to when the food is ready. */
    readiness: weight,
    /** Fewer recent deliveries (spreads the work). */
    workload: weight,
    rating: weight,
  }),
  /** How long a courier has to accept an offer. */
  offerTimeoutSeconds: z.number().int().min(15).max(300),
  /** Start offering this long before the food is ready. */
  leadMinutes: z.number().int().min(0).max(60),
  /** Only couriers this close to the restaurant. */
  maxRadiusKm: z.number().min(0.5).max(50),
  /** Flag a delivery (and tell the restaurant) when still unassigned this long after ready. */
  unassignableAfterMinutes: z.number().int().min(1).max(120),
});
export type DispatchSettings = z.output<typeof dispatchSettingsBody>;
export type DispatchSettingsBody = z.input<typeof dispatchSettingsBody>;

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  weights: { eta: 5, readiness: 2, workload: 1.5, rating: 1.5 },
  offerTimeoutSeconds: 45,
  leadMinutes: 12,
  maxRadiusKm: 8,
  unassignableAfterMinutes: 10,
};
