import type {
  CourierJob,
  CourierOffer,
  Delivery as DeliveryDto,
  DeliveryDetail,
  DeliveryPlace,
  DeliveryTracking,
  FailureReason,
  Vehicle,
} from '@dishpatch/contracts';
import type {
  Courier,
  Delivery,
  DeliveryOffer,
  DeliveryStatusChange,
  Zone,
} from '../../generated/prisma/client.js';

export type DeliveryWith = Delivery & {
  zone: Zone | null;
  courier: Courier | null;
  offers: (DeliveryOffer & { courier: Courier })[];
};

export const deliveryInclude = {
  zone: true,
  courier: true,
  offers: { include: { courier: true }, orderBy: { offeredAt: 'asc' } },
} as const;

const place = (value: unknown) => value as DeliveryPlace;

export function toDelivery(d: DeliveryWith): DeliveryDto {
  const pending = d.offers.find((o) => o.status === 'pending');
  return {
    id: d.id,
    orderId: d.orderId,
    orderNumber: d.orderNumber,
    organizationId: d.organizationId,
    branchId: d.branchId,
    status: d.status,
    zone: d.zone ? { id: d.zone.id, name: d.zone.name } : null,
    restaurantName: d.restaurantName,
    pickup: place(d.pickup),
    dropoff: place(d.dropoff),
    itemCount: d.itemCount,
    distanceKm: Math.round(d.distanceKm * 10) / 10,
    readyAt: d.readyAt.toISOString(),
    courier: d.courier
      ? {
          id: d.courier.id,
          name: d.courier.name,
          phone: d.courier.phone,
          vehicle: d.courier.vehicle as Vehicle,
        }
      : null,
    offer: pending
      ? {
          courierId: pending.courierId,
          courierName: pending.courier.name,
          expiresAt: pending.expiresAt.toISOString(),
        }
      : null,
    attempts: d.attempts,
    pickupEtaAt: d.pickupEtaAt?.toISOString() ?? null,
    dropoffEtaAt: d.dropoffEtaAt?.toISOString() ?? null,
    assignedAt: d.assignedAt?.toISOString() ?? null,
    pickedUpAt: d.pickedUpAt?.toISOString() ?? null,
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    unassignableSince: d.unassignableAt?.toISOString() ?? null,
    failure: d.failureReason
      ? { reason: d.failureReason as FailureReason, note: d.failureNote }
      : null,
    hasProof: Boolean(d.proofPublicId),
    createdAt: d.createdAt.toISOString(),
  };
}

export function toDeliveryDetail(
  d: DeliveryWith & { history: DeliveryStatusChange[] },
): DeliveryDetail {
  return {
    ...toDelivery(d),
    history: [...d.history]
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((h) => ({
        from: h.fromStatus,
        to: h.toStatus,
        at: h.at.toISOString(),
        by: h.by,
        note: h.note,
      })),
    offers: d.offers
      // Rows written when a courier hands a job back aren't real offers.
      .filter((o) => o.expiresAt > o.offeredAt)
      .map((o) => ({
        courierId: o.courierId,
        courierName: o.courier.name,
        status: o.status,
        offeredAt: o.offeredAt.toISOString(),
        respondedAt: o.respondedAt?.toISOString() ?? null,
        etaMinutes: o.etaSeconds === null ? null : Math.round(o.etaSeconds / 60),
        score: o.score,
      })),
  };
}

/** The drop-off's area only (street and customer come once the courier accepts). */
function area(dropoff: DeliveryPlace): string {
  const postcode = dropoff.address.postalCode?.split(' ')[0];
  return [dropoff.address.city, postcode].filter(Boolean).join(', ');
}

export function toCourierOffer(offer: DeliveryOffer, d: Delivery): CourierOffer {
  return {
    id: offer.id,
    deliveryId: d.id,
    expiresAt: offer.expiresAt.toISOString(),
    restaurantName: d.restaurantName,
    pickup: place(d.pickup),
    dropoffArea: area(place(d.dropoff)),
    pickupEtaMinutes:
      offer.etaSeconds === null ? null : Math.max(1, Math.round(offer.etaSeconds / 60)),
    tripKm: Math.round(d.distanceKm * 10) / 10,
    itemCount: d.itemCount,
    readyAt: d.readyAt.toISOString(),
  };
}

export function toCourierJob(d: Delivery, proofRequired: boolean): CourierJob {
  return {
    id: d.id,
    status: d.status,
    orderNumber: d.orderNumber,
    restaurantName: d.restaurantName,
    pickup: place(d.pickup),
    dropoff: place(d.dropoff),
    itemCount: d.itemCount,
    readyAt: d.readyAt.toISOString(),
    pickupEtaAt: d.pickupEtaAt?.toISOString() ?? null,
    dropoffEtaAt: d.dropoffEtaAt?.toISOString() ?? null,
    proofRequired,
  };
}

/** A tracking page's view, but for the courier's position (the tracking module adds it). */
export type TrackingView = Omit<DeliveryTracking, 'position'>;

export function toTracking(
  d: Delivery & { courier: Courier | null; history: DeliveryStatusChange[] },
): TrackingView {
  const pickup = place(d.pickup);
  const timeline: TrackingView['timeline'] = [];
  for (const h of [...d.history].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    // Back in the pool: what the previous courier did no longer counts.
    if (h.toStatus === 'pending_assignment') timeline.length = 0;
    timeline.push({ status: h.toStatus, at: h.at.toISOString() });
  }
  return {
    orderNumber: d.orderNumber,
    restaurant: { name: d.restaurantName, phone: pickup.phone, location: pickup.location },
    dropoff: { lat: d.dropoffLat, lng: d.dropoffLng },
    status: d.status,
    selfDelivery: d.selfDelivery,
    readyAt: d.readyAt.toISOString(),
    courier: d.courier
      ? {
          name: d.courier.name.trim().split(/\s+/)[0]!,
          vehicle: d.courier.vehicle as Vehicle,
        }
      : null,
    pickupEtaAt: d.pickupEtaAt?.toISOString() ?? null,
    dropoffEtaAt: d.dropoffEtaAt?.toISOString() ?? null,
    timeline,
  };
}
