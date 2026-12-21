import {
  createEvent,
  courierAvailabilityChanged,
  shiftEnded,
  type Availability,
  type EventEnvelope,
} from '@dishpatch/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import { SERVICE } from '../../service.js';

type Tx = Prisma.TransactionClient;

/** Shifts end this long after their end time for couriers who forgot to clock out. */
export const AUTO_CLOCK_OUT_GRACE_MS = 30 * 60_000;
const meta = { producer: SERVICE };

/** Sets a courier's availability (if it changes) and returns the event to publish with it. */
export async function changeAvailability(
  tx: Tx,
  courier: { id: string; zoneId: string; availability: Availability },
  to: Availability,
  at: Date,
  shiftId: string | null,
): Promise<EventEnvelope[]> {
  if (courier.availability === to) return [];
  await tx.courier.update({
    where: { id: courier.id },
    data: { availability: to, availabilityChangedAt: at },
  });
  return [
    createEvent(
      courierAvailabilityChanged,
      { courierId: courier.id, zoneId: courier.zoneId, from: courier.availability, to, shiftId },
      meta,
    ),
  ];
}

/** Clocks a courier out of a shift they're clocked into, and takes them offline. */
export async function clockOut(
  tx: Tx,
  assignment: { id: string; shiftId: string },
  courier: { id: string; zoneId: string; availability: Availability },
  at: Date,
  automatic: boolean,
): Promise<EventEnvelope[]> {
  await tx.shiftAssignment.update({
    where: { id: assignment.id },
    data: { status: 'completed', clockedOutAt: at },
  });
  return [
    createEvent(
      shiftEnded,
      {
        shiftId: assignment.shiftId,
        courierId: courier.id,
        zoneId: courier.zoneId,
        at: at.toISOString(),
        automatic,
      },
      meta,
    ),
    ...(await changeAvailability(tx, courier, 'offline', at, assignment.shiftId)),
  ];
}
