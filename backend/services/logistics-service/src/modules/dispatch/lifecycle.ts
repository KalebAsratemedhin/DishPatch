import { ConflictError } from '@dishpatch/common';
import {
  createEvent,
  deliveryStatusChanged,
  type DeliveryStatus,
  type EventEnvelope,
} from '@dishpatch/contracts';
import type { Delivery, Prisma } from '../../generated/prisma/client.js';
import { SERVICE } from '../../service.js';
import {
  AUTO_CLOCK_OUT_GRACE_MS,
  changeAvailability,
  clockOut,
} from '../workforce/availability.js';

type Tx = Prisma.TransactionClient;

export const deliveryMeta = (d: Pick<Delivery, 'organizationId'>) => ({
  producer: SERVICE,
  tenantId: d.organizationId,
});

export const deliveryRef = (
  d: Pick<Delivery, 'id' | 'orderId' | 'organizationId' | 'branchId'>,
) => ({
  deliveryId: d.id,
  orderId: d.orderId,
  organizationId: d.organizationId,
  branchId: d.branchId,
});

/**
 * Moves a delivery on, only if it's still in the status it was read in (two taps, or a courier
 * and ops at once, can't both win). Records the history; returns delivery.status_changed.
 */
export async function moveDelivery(
  tx: Tx,
  delivery: Delivery,
  to: DeliveryStatus,
  at: Date,
  data: Prisma.DeliveryUncheckedUpdateManyInput = {},
  by: string | null = null,
  note: string | null = null,
): Promise<{ delivery: Delivery; events: EventEnvelope[] }> {
  const { count } = await tx.delivery.updateMany({
    where: { id: delivery.id, status: delivery.status },
    // The service's clock, not the database's: "finished in the last 3 hours" reads it.
    data: { ...data, status: to, updatedAt: at },
  });
  if (count === 0)
    throw new ConflictError('This delivery changed meanwhile. Refresh and try again.');
  await tx.deliveryStatusChange.create({
    data: { deliveryId: delivery.id, fromStatus: delivery.status, toStatus: to, at, by, note },
  });
  const updated = await tx.delivery.findUniqueOrThrow({ where: { id: delivery.id } });
  return {
    delivery: updated,
    events: [
      createEvent(
        deliveryStatusChanged,
        {
          ...deliveryRef(updated),
          from: delivery.status,
          to,
          courierId: updated.courierId,
          at: at.toISOString(),
        },
        deliveryMeta(updated),
      ),
    ],
  };
}

/**
 * After a courier's job ends (or is taken away): back to available while on shift, or off shift
 * entirely if it ended while they were delivering.
 */
export async function freeCourier(tx: Tx, courierId: string, at: Date): Promise<EventEnvelope[]> {
  const courier = await tx.courier.findUnique({ where: { id: courierId } });
  if (!courier || courier.availability !== 'on_delivery') return [];
  const assignment = await tx.shiftAssignment.findFirst({
    where: { courierId, status: 'clocked_in' },
    include: { shift: true },
  });
  if (!assignment) return changeAvailability(tx, courier, 'offline', at, null);
  if (assignment.shift.endsAt.getTime() + AUTO_CLOCK_OUT_GRACE_MS < at.getTime()) {
    return clockOut(tx, assignment, courier, at, true);
  }
  return changeAvailability(tx, courier, 'available', at, assignment.shiftId);
}

/** Offers still out for a delivery are void (it was taken, cancelled or reassigned). */
export async function withdrawOffers(tx: Tx, deliveryId: string, at: Date) {
  await tx.deliveryOffer.updateMany({
    where: { deliveryId, status: 'pending' },
    data: { status: 'withdrawn', respondedAt: at },
  });
}

/**
 * Puts a delivery back in the pool (ops unassigned it, or the courier couldn't do it): the courier
 * is freed and won't be offered it again.
 */
export async function returnToPool(
  tx: Tx,
  delivery: Delivery,
  at: Date,
  by: string | null,
  note: string | null,
): Promise<{ delivery: Delivery; events: EventEnvelope[] }> {
  const courierId = delivery.courierId;
  const moved = await moveDelivery(
    tx,
    delivery,
    'pending_assignment',
    at,
    {
      courierId: null,
      pickupEtaAt: null,
      dropoffEtaAt: null,
      assignedAt: null,
      arrivedPickupAt: null,
      dispatchFrom: at,
    },
    by,
    note,
  );
  const events = [...moved.events];
  if (courierId) {
    // Marks them as having turned it down, so dispatch looks elsewhere.
    await tx.deliveryOffer.create({
      data: {
        deliveryId: delivery.id,
        courierId,
        status: 'declined',
        score: 0,
        offeredAt: at,
        expiresAt: at,
        respondedAt: at,
      },
    });
    events.push(...(await freeCourier(tx, courierId, at)));
  }
  return { delivery: moved.delivery, events };
}
