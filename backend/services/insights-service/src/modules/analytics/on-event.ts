import {
  branchCreated,
  branchUpdated,
  deliveryAssigned,
  deliveryCompleted,
  deliveryCreated,
  deliveryFailed,
  deliveryUnassignable,
  orderAccepted,
  orderCreated,
  orderStatusChanged,
  ratingSubmitted,
  shiftEnded,
  shiftStarted,
  usageRecorded,
  type BranchLookup,
  type EventEnvelope,
} from '@dishpatch/contracts';
import {
  changeOrder,
  placedAt,
  saveShiftWork,
  saveZone,
  withRating,
  withStatus,
  type Tx,
} from './facts.js';

/** The events reports are made of. */
export const ANALYTICS_EVENTS = [
  branchCreated,
  branchUpdated,
  orderCreated,
  orderAccepted,
  orderStatusChanged,
  deliveryCreated,
  deliveryAssigned,
  deliveryUnassignable,
  deliveryCompleted,
  deliveryFailed,
  usageRecorded,
  ratingSubmitted,
  shiftStarted,
  shiftEnded,
].map((definition) => definition.type);

/** The branch whose name and time zone an event needs, looked up before its transaction. */
export function branchNeededFor(event: EventEnvelope): string | null {
  switch (event.type) {
    case orderCreated.type:
    case branchCreated.type:
    case branchUpdated.type:
      return (event.payload as { branchId: string }).branchId;
    default:
      return null;
  }
}

export async function saveBranch(tx: Tx, branch: BranchLookup): Promise<void> {
  const data = {
    organizationId: branch.organizationId,
    organizationName: branch.organizationName,
    name: branch.name,
    timezone: branch.timezone,
  };
  await tx.branchDimension.upsert({
    where: { id: branch.id },
    create: { id: branch.id, ...data },
    update: data,
  });
}

/**
 * Records an event in the facts. Events may arrive in any order: each adds what it knows, and
 * times say which of two is the latest. Runs in the consumer's transaction.
 */
export async function onEvent(
  tx: Tx,
  event: EventEnvelope,
  branch: BranchLookup | null,
): Promise<void> {
  const occurredAt = new Date(event.occurredAt);
  if (branch) await saveBranch(tx, branch);

  switch (event.type) {
    case branchCreated.type:
    case branchUpdated.type: {
      // The lookup may be a cached copy from just before this change.
      const { branchId, name, timezone } = branchUpdated.payload.parse(event.payload);
      await tx.branchDimension.updateMany({ where: { id: branchId }, data: { name, timezone } });
      return;
    }
    case orderCreated.type: {
      const p = orderCreated.payload.parse(event.payload);
      const at = p.createdAt ? new Date(p.createdAt) : occurredAt;
      const known = await tx.branchDimension.findUnique({ where: { id: p.branchId } });
      await changeOrder(tx, p, (fact) => ({
        ...placedAt(at, known?.timezone ?? 'UTC'),
        channel: p.channel,
        fulfillment: p.fulfillment,
        currency: p.currency,
        // The restaurant's sales: the delivery fee isn't theirs.
        totalMinor: p.subtotalMinor,
        ...withStatus(fact, p.status, at),
      }));
      return;
    }
    case orderAccepted.type: {
      const p = orderAccepted.payload.parse(event.payload);
      const promisedReadyAt = new Date(p.readyAt);
      await changeOrder(tx, p, () => ({
        // Exactly when it was accepted, whenever the event was written.
        acceptedAt: new Date(promisedReadyAt.getTime() - p.prepTimeMinutes * 60_000),
        promisedReadyAt,
      }));
      return;
    }
    case orderStatusChanged.type: {
      const p = orderStatusChanged.payload.parse(event.payload);
      const at = p.at ? new Date(p.at) : occurredAt;
      await changeOrder(tx, p, (fact) => ({
        ...withStatus(fact, p.to, at),
        ...(p.to === 'ready_for_pickup' ? { readyAt: at } : {}),
        // A collected pickup order is complete; for deliveries, "delivered" is still to come and
        // replaces this (reports look at the status too).
        ...(p.to === 'delivered' || (p.to === 'picked_up' && !fact.completedAt)
          ? { completedAt: at }
          : {}),
      }));
      return;
    }
    case deliveryCreated.type: {
      const p = deliveryCreated.payload.parse(event.payload);
      if (p.zoneId && p.zoneName) {
        await saveZone(tx, {
          id: p.zoneId,
          name: p.zoneName,
          timezone: p.zoneTimezone ?? 'UTC',
        });
      }
      await changeOrder(tx, p, () => ({ zoneId: p.zoneId }));
      return;
    }
    case deliveryAssigned.type: {
      const p = deliveryAssigned.payload.parse(event.payload);
      await changeOrder(tx, p, (fact) => {
        const first = !fact.assignedAt || occurredAt < fact.assignedAt;
        const latest = !fact.assignedAt || occurredAt >= fact.assignedAt;
        return {
          // Reassigned later: the customer still expects it at the time first given.
          ...(p.dropoffEtaAt && (first || !fact.promisedDropoffAt)
            ? { promisedDropoffAt: new Date(p.dropoffEtaAt) }
            : {}),
          ...(latest ? { assignedAt: occurredAt, courierId: p.courierId } : {}),
        };
      });
      return;
    }
    case deliveryUnassignable.type: {
      const p = deliveryUnassignable.payload.parse(event.payload);
      await changeOrder(tx, p, () => ({ unassigned: true }));
      return;
    }
    case deliveryCompleted.type: {
      const p = deliveryCompleted.payload.parse(event.payload);
      await changeOrder(tx, p, () => ({
        courierId: p.courierId,
        courierDelivered: true,
        courierEndedAt: new Date(p.at),
      }));
      return;
    }
    case deliveryFailed.type: {
      const p = deliveryFailed.payload.parse(event.payload);
      await changeOrder(tx, p, () => ({ courierEndedAt: occurredAt }));
      return;
    }
    case usageRecorded.type: {
      const p = usageRecorded.payload.parse(event.payload);
      await changeOrder(tx, p, () => ({
        feeMinor: p.feeMinor,
        surchargeMinor: p.surchargeMinor,
      }));
      return;
    }
    case ratingSubmitted.type: {
      const p = ratingSubmitted.payload.parse(event.payload);
      await changeOrder(tx, { ...p, ...p.ratedOrder }, (fact) =>
        withRating(fact, p.rating, new Date(p.at)),
      );
      return;
    }
    case shiftStarted.type: {
      const p = shiftStarted.payload.parse(event.payload);
      if (p.zoneName) {
        await saveZone(tx, {
          id: p.zoneId,
          name: p.zoneName,
          timezone: p.zoneTimezone ?? 'UTC',
        });
      }
      await saveShiftWork(tx, { ...p, startedAt: new Date(p.at) });
      return;
    }
    case shiftEnded.type: {
      const p = shiftEnded.payload.parse(event.payload);
      await saveShiftWork(tx, { ...p, endedAt: new Date(p.at) });
      return;
    }
    default:
  }
}
