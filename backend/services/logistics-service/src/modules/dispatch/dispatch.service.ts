import { randomBytes } from 'node:crypto';
import { AppError, NotFoundError } from '@dishpatch/common';
import {
  ACTIVE_DELIVERY_STATUSES,
  createEvent,
  DEFAULT_DISPATCH_SETTINGS,
  deliveryAssigned,
  deliveryCompleted,
  deliveryCreated,
  deliveryFailed,
  deliveryOffered,
  deliveryPickedUp,
  deliveryStatusChanged,
  deliveryUnassignable,
  dispatchSettingsBody,
  etaUpdated,
  REASSIGNABLE_DELIVERY_STATUSES,
  type completeDeliveryBody,
  type CourierWork,
  type DeliveryDetail,
  type DeliveryPlace,
  type DeliveryStatus,
  type DispatchBoard,
  type DispatchCandidate,
  type DispatchSettings,
  type DispatchSettingsBody,
  type DocumentLink,
  type DocumentUploadSignature,
  type EventEnvelope,
  type failDeliveryBody,
  type GeoPoint,
  type orderAccepted,
  type Vehicle,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Courier, Delivery, Prisma, Zone } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { distanceKm } from '../../infra/geo.js';
import type { Located } from '../../infra/locations.js';
import { changeAvailability } from '../workforce/availability.js';
import type { OpsActor } from '../workforce/deps.js';
import type { DispatchDeps } from './deps.js';
import { baseSeconds, learnFactor, zoneFactor } from './eta.js';
import {
  deliveryMeta,
  deliveryRef,
  freeCourier,
  moveDelivery,
  returnToPool,
  withdrawOffers,
} from './lifecycle.js';
import {
  deliveryInclude,
  toCourierJob,
  toCourierOffer,
  toDelivery,
  toDeliveryDetail,
  toTracking,
  type TrackingView,
} from './mappers.js';
import { scoreCandidate } from './scoring.js';

type Tx = Prisma.TransactionClient;
type AcceptedPayload = z.output<typeof orderAccepted.payload>;
type BranchLookup = Awaited<ReturnType<DispatchDeps['merchant']['branch']>>;

const MINUTE = 60_000;
/** How far back "recent deliveries" (workload) and the board's finished list look. */
const RECENT_MS = 3 * 60 * MINUTE;
/** How long after the food is ready a customer's tracking link works. */
const TRACKING_LINK_MS = 24 * 60 * MINUTE;
/** ETAs are recalculated from the courier's position this often at most… */
const ETA_EVERY_MS = 30_000;
/** …and changed only when they moved this much. */
const ETA_CHANGE_MS = MINUTE;
const TERMINAL: DeliveryStatus[] = ['delivered', 'failed', 'cancelled'];
const ACTIVE = [...ACTIVE_DELIVERY_STATUSES] as DeliveryStatus[];
const REASSIGNABLE = [...REASSIGNABLE_DELIVERY_STATUSES] as DeliveryStatus[];

const AVAILABILITY_BLOCKERS: Record<string, string> = {
  offline: 'Off shift',
  break: 'On a break',
  on_delivery: 'On a delivery',
};

interface Ranked {
  courier: Courier;
  located: Located | null;
  straightKm: number | null;
  etaSeconds: number | null;
  score: number | null;
  blocker: string | null;
}

const point = (lat: number, lng: number): GeoPoint => ({ lat, lng });

export function createDispatch(deps: DispatchDeps) {
  const { db, events, documents, routing, merchant, locations, locks, live, logger } = deps;
  const now = deps.now ?? (() => new Date());

  // ---- settings (cached briefly: dispatch reads them every few seconds) ----
  let cached: { value: DispatchSettings; at: number } | null = null;
  async function settings(): Promise<DispatchSettings> {
    if (cached && Date.now() - cached.at < 15_000) return cached.value;
    const row = await db.dispatchSettings.findUnique({ where: { id: 1 } });
    const parsed = row ? dispatchSettingsBody.safeParse(row.settings) : null;
    const value = parsed?.success ? parsed.data : DEFAULT_DISPATCH_SETTINGS;
    cached = { value, at: Date.now() };
    return value;
  }

  /** After a commit: tells open tracking pages which deliveries changed (best effort). */
  async function announce(committed: EventEnvelope[]) {
    const changed = new Set(
      committed
        .filter((e) => e.type === deliveryStatusChanged.type || e.type === etaUpdated.type)
        .map((e) => (e.payload as { deliveryId: string }).deliveryId),
    );
    for (const id of changed) {
      await live
        .publish(id, { type: 'changed' })
        .catch((err: unknown) => logger.warn({ err, deliveryId: id }, 'Live push failed'));
    }
  }

  /** Runs a change and its events in one transaction, then wakes the relay. */
  async function commit<T>(fn: (tx: Tx) => Promise<{ value: T; events: EventEnvelope[] }>) {
    const result = await db.$transaction(async (tx) => {
      const out = await fn(tx);
      if (out.events.length > 0) await addToOutbox(tx, out.events);
      return out;
    });
    if (result.events.length > 0) {
      events.notify();
      await announce(result.events);
    }
    return result.value;
  }

  /** Locks a delivery row for the rest of the transaction. */
  async function lockRow(tx: Tx, id: string): Promise<Delivery> {
    await tx.$queryRaw`SELECT id FROM "dispatch"."deliveries" WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.delivery.findUnique({ where: { id } });
    if (!row) throw new NotFoundError('Delivery not found');
    return row;
  }

  /** Serializes work on one delivery across instances (offers, accepting, ops assigning). */
  async function exclusive<T>(deliveryId: string, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const result = await locks.run(`delivery:${deliveryId}`, 15_000, fn);
      if (result.ran) return result.value;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new AppError(409, 'BUSY', 'Someone else is changing this delivery. Try again.');
  }

  async function zoneFor(location: GeoPoint): Promise<Zone | null> {
    const zones = await db.zone.findMany();
    let best: { zone: Zone; km: number } | null = null;
    for (const zone of zones) {
      const km = distanceKm({ lat: zone.centerLat, lng: zone.centerLng }, location);
      if (km <= zone.radiusKm && (!best || km < best.km)) best = { zone, km };
    }
    return best?.zone ?? null;
  }

  async function estimate(
    from: GeoPoint,
    to: GeoPoint,
    vehicle: Vehicle,
    zone: Zone | null,
    at: Date,
  ): Promise<{ base: number; seconds: number }> {
    const leg = await routing.route(from, to);
    const base = baseSeconds(leg, distanceKm(from, to), vehicle);
    return { base, seconds: Math.round(base * (await zoneFactor(db, zone, at))) };
  }

  // ---------------------------------------------------------------------------------------------
  // Ranking couriers for a delivery.
  // ---------------------------------------------------------------------------------------------

  /**
   * Scores couriers for a delivery. For auto-dispatch: available couriers in the delivery's zone
   * who haven't turned it down and aren't deciding on another offer. For ops: everyone on shift,
   * each with the reason auto-dispatch would skip them.
   */
  async function rank(
    d: Delivery & { zone: Zone | null },
    s: DispatchSettings,
    forOps: boolean,
  ): Promise<Ranked[]> {
    const at = now();
    const couriers = await db.courier.findMany({
      where: {
        status: 'active',
        ...(forOps
          ? { availability: { not: 'offline' } }
          : { availability: 'available', ...(d.zoneId ? { zoneId: d.zoneId } : {}) }),
      },
    });
    if (couriers.length === 0) return [];
    const ids = couriers.map((c) => c.id);
    const [located, offers, busy, recent] = await Promise.all([
      locations.get(ids, at),
      db.deliveryOffer.findMany({
        where: { deliveryId: d.id, status: { not: 'pending' } },
        select: { courierId: true },
      }),
      db.deliveryOffer.findMany({
        where: { courierId: { in: ids }, status: 'pending', deliveryId: { not: d.id } },
        select: { courierId: true },
      }),
      db.delivery.groupBy({
        by: ['courierId'],
        where: {
          courierId: { in: ids },
          status: 'delivered',
          deliveredAt: { gte: new Date(at.getTime() - RECENT_MS) },
        },
        _count: { _all: true },
      }),
    ]);
    const declined = new Set(offers.map((o) => o.courierId));
    const deciding = new Set(busy.map((o) => o.courierId));
    const workload = new Map(recent.map((r) => [r.courierId, r._count._all]));
    const pickup = point(d.pickupLat, d.pickupLng);

    // Road times for located couriers near enough (one routing request).
    const near = couriers.filter((c) => {
      const loc = located.get(c.id);
      return loc && (forOps || distanceKm(loc, pickup) <= s.maxRadiusKm);
    });
    const legs = await routing.toOne(
      near.map((c) => located.get(c.id)!),
      pickup,
    );
    const legOf = new Map(near.map((c, i) => [c.id, legs[i] ?? null]));
    const factor = await zoneFactor(db, d.zone, at);

    const ranked = couriers.map((courier): Ranked => {
      const loc = located.get(courier.id) ?? null;
      const straightKm = loc ? distanceKm(loc, pickup) : null;
      const etaSeconds =
        loc && straightKm !== null
          ? Math.round(
              baseSeconds(legOf.get(courier.id) ?? null, straightKm, courier.vehicle) * factor,
            )
          : null;
      let blocker: string | null = AVAILABILITY_BLOCKERS[courier.availability] ?? null;
      if (!blocker && d.zoneId && courier.zoneId !== d.zoneId) blocker = 'Works in another zone';
      if (!blocker && straightKm !== null && straightKm > s.maxRadiusKm) {
        blocker = `Too far (${straightKm.toFixed(1)} km)`;
      }
      if (!blocker && declined.has(courier.id)) blocker = 'Turned this job down';
      if (!blocker && deciding.has(courier.id)) blocker = 'Deciding on another offer';
      const score = blocker
        ? null
        : scoreCandidate(
            {
              etaSeconds,
              arrival: etaSeconds === null ? null : new Date(at.getTime() + etaSeconds * 1000),
              readyAt: d.readyAt,
              recentDeliveries: workload.get(courier.id) ?? 0,
              rating: courier.ratingAverage,
            },
            s.weights,
          );
      return { courier, located: loc, straightKm, etaSeconds, score, blocker };
    });
    return ranked.sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        (a.straightKm ?? Infinity) - (b.straightKm ?? Infinity),
    );
  }

  /** Offers a due delivery to its best candidate. True when an offer went out. */
  async function dispatchOne(deliveryId: string): Promise<boolean> {
    const result = await locks.run(`delivery:${deliveryId}`, 15_000, async () => {
      const at = now();
      const s = await settings();
      const d = await db.delivery.findUnique({
        where: { id: deliveryId },
        include: { zone: true },
      });
      if (!d || d.status !== 'pending_assignment' || d.dispatchFrom > at) return false;
      const out = await db.deliveryOffer.count({ where: { deliveryId, status: 'pending' } });
      if (out > 0) return false;
      const best = (await rank(d, s, false)).find((c) => c.score !== null);
      if (!best) return false;
      return commit(async (tx) => {
        const row = await lockRow(tx, deliveryId);
        if (row.status !== 'pending_assignment') return { value: false, events: [] };
        const clash = await tx.deliveryOffer.count({
          where: {
            status: 'pending',
            OR: [{ deliveryId }, { courierId: best.courier.id }],
          },
        });
        if (clash > 0) return { value: false, events: [] };
        const expiresAt = new Date(at.getTime() + s.offerTimeoutSeconds * 1000);
        await tx.deliveryOffer.create({
          data: {
            deliveryId,
            courierId: best.courier.id,
            score: best.score!,
            etaSeconds: best.etaSeconds,
            distanceKm: best.straightKm,
            offeredAt: at,
            expiresAt,
          },
        });
        await tx.delivery.update({
          where: { id: deliveryId },
          data: { attempts: { increment: 1 } },
        });
        return {
          value: true,
          events: [
            createEvent(
              deliveryOffered,
              {
                ...deliveryRef(row),
                courierId: best.courier.id,
                expiresAt: expiresAt.toISOString(),
                attempt: row.attempts + 1,
                score: best.score!,
              },
              deliveryMeta(row),
            ),
          ],
        };
      });
    });
    return result.ran ? result.value : false;
  }

  // ---------------------------------------------------------------------------------------------
  // The dispatch loop.
  // ---------------------------------------------------------------------------------------------

  let kicked: ReturnType<typeof setTimeout> | null = null;

  /**
   * One pass: expire unanswered offers, withdraw offers from couriers who went off, flag deliveries
   * past their SLA, and offer every due delivery to its next best courier.
   */
  async function tick(): Promise<{ offered: number; expired: number; unassignable: number }> {
    const result = await locks.run('dispatch:tick', 60_000, async () => {
      const at = now();
      const s = await settings();
      const expired = await db.deliveryOffer.updateMany({
        where: { status: 'pending', expiresAt: { lte: at } },
        data: { status: 'expired', respondedAt: at },
      });
      await db.deliveryOffer.updateMany({
        where: { status: 'pending', courier: { availability: { not: 'available' } } },
        data: { status: 'withdrawn', respondedAt: at },
      });

      const late = await db.delivery.findMany({
        where: {
          status: 'pending_assignment',
          unassignableAt: null,
          readyAt: { lte: new Date(at.getTime() - s.unassignableAfterMinutes * MINUTE) },
        },
        take: 100,
      });
      for (const d of late) {
        await commit(async (tx) => {
          const { count } = await tx.delivery.updateMany({
            where: { id: d.id, status: 'pending_assignment', unassignableAt: null },
            data: { unassignableAt: at },
          });
          if (count === 0) return { value: null, events: [] };
          logger.warn({ deliveryId: d.id, orderId: d.orderId }, 'No courier found in time');
          return {
            value: null,
            events: [
              createEvent(
                deliveryUnassignable,
                { ...deliveryRef(d), readyAt: d.readyAt.toISOString(), attempts: d.attempts },
                deliveryMeta(d),
              ),
            ],
          };
        });
      }

      const due = await db.delivery.findMany({
        where: {
          status: 'pending_assignment',
          dispatchFrom: { lte: at },
          offers: { none: { status: 'pending' } },
        },
        orderBy: { readyAt: 'asc' },
        take: 50,
        select: { id: true },
      });
      let offered = 0;
      for (const { id } of due) {
        try {
          if (await dispatchOne(id)) offered += 1;
        } catch (err) {
          logger.warn({ err, deliveryId: id }, 'Dispatching a delivery failed');
        }
      }
      return { offered, expired: expired.count, unassignable: late.length };
    });
    return result.ran ? result.value : { offered: 0, expired: 0, unassignable: 0 };
  }

  /** Runs a pass soon (a courier came free, an offer was declined, a delivery appeared). */
  function kick() {
    if (kicked) return;
    kicked = setTimeout(() => {
      kicked = null;
      tick().catch((err: unknown) => logger.warn({ err }, 'Dispatch pass failed'));
    }, 50);
    kicked.unref?.();
  }

  // ---------------------------------------------------------------------------------------------
  // Following orders (order-service events).
  // ---------------------------------------------------------------------------------------------

  /** The restaurant, looked up before the transaction (a network call; throws to retry). */
  async function branchFor(payload: AcceptedPayload): Promise<BranchLookup> {
    if (payload.fulfillment !== 'delivery' || !payload.delivery) return null;
    return merchant.branch(payload.branchId);
  }

  async function createFromOrder(
    tx: Tx,
    payload: AcceptedPayload,
    branch: BranchLookup,
  ): Promise<EventEnvelope[]> {
    const order = payload.delivery;
    if (payload.fulfillment !== 'delivery' || !order) return [];
    if (!branch) {
      logger.warn(
        { orderId: payload.orderId },
        'Delivery order for an unknown branch: not dispatched',
      );
      return [];
    }
    if (await tx.delivery.findUnique({ where: { orderId: payload.orderId } })) return [];
    const at = now();
    const s = await settings();
    const readyAt = new Date(payload.readyAt);
    const zone = await zoneFor(branch.location);
    const restaurantName = order.restaurantName ?? branch.organizationName;
    const pickup: DeliveryPlace = {
      name: [restaurantName, order.branchName ?? branch.name].filter(Boolean).join(' · '),
      address: branch.address ?? {
        line1: branch.name,
        line2: null,
        city: '',
        postalCode: null,
        country: '',
      },
      location: branch.location,
      phone: branch.phone ?? null,
      instructions: null,
    };
    const { location, instructions, ...address } = order.dropoff;
    const dropoff: DeliveryPlace = {
      name: order.customer.name,
      address: {
        line1: address.line1,
        line2: address.line2 ?? null,
        city: address.city,
        postalCode: address.postalCode ?? null,
        country: address.country,
      },
      location,
      phone: order.customer.phone,
      instructions: [instructions, order.notes].filter(Boolean).join(' · ') || null,
    };
    const d = await tx.delivery.create({
      data: {
        orderId: payload.orderId,
        organizationId: payload.organizationId,
        branchId: payload.branchId,
        orderNumber: payload.number,
        zoneId: zone?.id ?? null,
        restaurantName,
        pickup: pickup as unknown as Prisma.InputJsonValue,
        pickupLat: branch.location.lat,
        pickupLng: branch.location.lng,
        dropoff: dropoff as unknown as Prisma.InputJsonValue,
        dropoffLat: location.lat,
        dropoffLng: location.lng,
        itemCount: order.itemCount,
        distanceKm: distanceKm(branch.location, location),
        readyAt,
        dispatchFrom: new Date(readyAt.getTime() - s.leadMinutes * MINUTE),
        trackingToken: randomBytes(24).toString('base64url'),
        trackingExpiresAt: new Date(readyAt.getTime() + TRACKING_LINK_MS),
        createdAt: at,
      },
    });
    await tx.deliveryStatusChange.create({
      data: { deliveryId: d.id, fromStatus: null, toStatus: 'pending_assignment', at },
    });
    return [
      createEvent(
        deliveryCreated,
        {
          ...deliveryRef(d),
          zoneId: d.zoneId,
          zoneName: zone?.name ?? null,
          zoneTimezone: zone?.timezone ?? null,
          readyAt: readyAt.toISOString(),
          trackingToken: d.trackingToken,
        },
        deliveryMeta(d),
      ),
      createEvent(
        // The first status, for consumers following every change.
        deliveryStatusChanged,
        {
          ...deliveryRef(d),
          from: null,
          to: 'pending_assignment',
          courierId: null,
          at: at.toISOString(),
        },
        deliveryMeta(d),
      ),
    ];
  }

  /** The customer rated the courier (or changed the rating): updates the courier's average. */
  async function onCourierRated(tx: Tx, orderId: string, rating: number, at: Date) {
    const d = await tx.delivery.findUnique({ where: { orderId } });
    if (!d?.courierId || d.status !== 'delivered') return;
    // One courier's ratings at a time, or two at once would each miss the other.
    await tx.$executeRaw`
      SELECT 1 FROM "workforce"."couriers" WHERE id = ${d.courierId}::uuid FOR UPDATE`;
    const { count } = await tx.delivery.updateMany({
      where: { id: d.id, OR: [{ courierRatedAt: null }, { courierRatedAt: { lt: at } }] },
      data: { courierRating: rating, courierRatedAt: at },
    });
    if (count === 0) return;
    const { _avg, _count } = await tx.delivery.aggregate({
      where: { courierId: d.courierId, courierRating: { not: null } },
      _avg: { courierRating: true },
      _count: { courierRating: true },
    });
    await tx.courier.update({
      where: { id: d.courierId },
      data: { ratingAverage: _avg.courierRating, ratingCount: _count.courierRating },
    });
  }

  /** The kitchen moved its ready time (or marked the food ready). */
  async function onReadyTime(tx: Tx, orderId: string, readyAt: Date): Promise<EventEnvelope[]> {
    const d = await tx.delivery.findUnique({ where: { orderId } });
    if (!d || TERMINAL.includes(d.status)) return [];
    const s = await settings();
    await tx.delivery.update({
      where: { id: d.id },
      data: {
        readyAt,
        ...(d.status === 'pending_assignment'
          ? { dispatchFrom: new Date(readyAt.getTime() - s.leadMinutes * MINUTE) }
          : {}),
      },
    });
    return [];
  }

  /** The order was cancelled, or the restaurant delivered it some other way. */
  async function cancelForOrder(
    tx: Tx,
    orderId: string,
    reason: string,
    options: { onlyUnassigned?: boolean } = {},
  ): Promise<EventEnvelope[]> {
    const d = await tx.delivery.findUnique({ where: { orderId } });
    if (!d || TERMINAL.includes(d.status)) return [];
    if (options.onlyUnassigned && d.status !== 'pending_assignment') return [];
    const at = now();
    await withdrawOffers(tx, d.id, at);
    const moved = await moveDelivery(
      tx,
      d,
      'cancelled',
      at,
      { cancelReason: reason, selfDelivery: Boolean(options.onlyUnassigned) },
      null,
      reason,
    );
    return [...moved.events, ...(d.courierId ? await freeCourier(tx, d.courierId, at) : [])];
  }

  // ---------------------------------------------------------------------------------------------
  // The courier's side.
  // ---------------------------------------------------------------------------------------------

  async function activeCourier(userId: string): Promise<Courier> {
    const courier = await db.courier.findUnique({ where: { userId } });
    if (!courier) throw new AppError(404, 'NOT_APPLIED', 'You haven’t applied to deliver yet');
    if (courier.status !== 'active') {
      throw new AppError(403, 'COURIER_NOT_ACTIVE', 'Only active couriers can take deliveries');
    }
    return courier;
  }

  async function myJob(courier: Courier, deliveryId: string): Promise<Delivery> {
    const d = await db.delivery.findFirst({ where: { id: deliveryId, courierId: courier.id } });
    if (!d) throw new NotFoundError('This isn’t one of your deliveries');
    return d;
  }

  function expectStatus(d: Delivery, allowed: DeliveryStatus[], message: string) {
    if (!allowed.includes(d.status)) throw new AppError(409, 'WRONG_STEP', message);
  }

  async function work(userId: string): Promise<CourierWork> {
    const courier = await activeCourier(userId);
    const at = now();
    const [offer, job, located] = await Promise.all([
      db.deliveryOffer.findFirst({
        where: { courierId: courier.id, status: 'pending', expiresAt: { gt: at } },
        include: { delivery: true },
      }),
      db.delivery.findFirst({ where: { courierId: courier.id, status: { in: ACTIVE } } }),
      locations.get([courier.id], at),
    ]);
    return {
      availability: courier.availability,
      offer: offer ? toCourierOffer(offer, offer.delivery) : null,
      job: job ? toCourierJob(job, documents.enabled) : null,
      located: located.has(courier.id),
    };
  }

  /** When each delivery's ETA was last recalculated (this instance). */
  const etaCheckedAt = new Map<string, number>();

  return {
    settings,
    tick,
    kick,
    branchFor,
    createFromOrder,
    onReadyTime,
    onCourierRated,
    cancelForOrder,
    announce,

    // ---- tracking ----

    /** What a tracking link shows, and the courier to follow while they're on the job. */
    async forTracking(
      token: string,
    ): Promise<{ deliveryId: string; courierId: string | null; view: TrackingView }> {
      const d = await db.delivery.findUnique({
        where: { trackingToken: token },
        include: { courier: true, history: true },
      });
      if (!d) throw new NotFoundError('We don’t know this tracking link');
      if (!d.trackingExpiresAt || d.trackingExpiresAt <= now()) {
        throw new AppError(410, 'TRACKING_EXPIRED', 'This tracking link has expired');
      }
      return {
        deliveryId: d.id,
        courierId: ACTIVE.includes(d.status) ? d.courierId : null,
        view: toTracking(d),
      };
    },

    /** Recalculates a delivery's ETAs from where its courier is now (at most every 30 s). */
    async refreshEta(deliveryId: string, from: GeoPoint, at: Date): Promise<void> {
      if (at.getTime() - (etaCheckedAt.get(deliveryId) ?? 0) < ETA_EVERY_MS) return;
      if (etaCheckedAt.size > 1000) etaCheckedAt.clear();
      etaCheckedAt.set(deliveryId, at.getTime());

      const d = await db.delivery.findUnique({
        where: { id: deliveryId },
        include: { zone: true, courier: true },
      });
      // At the door (either one) there is nothing left to estimate.
      if (!d?.courier || (d.status !== 'assigned' && d.status !== 'picked_up')) return;
      const pickup = point(d.pickupLat, d.pickupLng);
      const dropoff = point(d.dropoffLat, d.dropoffLng);
      const { vehicle } = d.courier;
      let { pickupEtaAt, dropoffEtaAt } = d;
      if (d.status === 'assigned') {
        const toPickup = await estimate(from, pickup, vehicle, d.zone, at);
        const trip = await estimate(pickup, dropoff, vehicle, d.zone, at);
        pickupEtaAt = new Date(at.getTime() + toPickup.seconds * 1000);
        dropoffEtaAt = new Date(
          Math.max(pickupEtaAt.getTime(), d.readyAt.getTime()) + trip.seconds * 1000,
        );
      } else {
        const trip = await estimate(from, dropoff, vehicle, d.zone, at);
        dropoffEtaAt = new Date(at.getTime() + trip.seconds * 1000);
      }
      const moved = (a: Date | null, b: Date | null) =>
        Math.abs((a?.getTime() ?? 0) - (b?.getTime() ?? 0)) >= ETA_CHANGE_MS;
      if (!moved(pickupEtaAt, d.pickupEtaAt) && !moved(dropoffEtaAt, d.dropoffEtaAt)) return;

      await commit(async (tx) => {
        // Only if it's still the same leg with the same courier.
        const { count } = await tx.delivery.updateMany({
          where: { id: d.id, status: d.status, courierId: d.courierId },
          data: { pickupEtaAt, dropoffEtaAt },
        });
        return {
          value: null,
          events:
            count === 0
              ? []
              : [
                  createEvent(
                    etaUpdated,
                    {
                      ...deliveryRef(d),
                      pickupEtaAt: pickupEtaAt?.toISOString() ?? null,
                      dropoffEtaAt: dropoffEtaAt?.toISOString() ?? null,
                    },
                    deliveryMeta(d),
                  ),
                ],
        };
      });
    },

    // ---- courier ----
    work,

    /** Stores where a courier is; returns the delivery they're on, if any. */
    async shareLocation(userId: string, location: GeoPoint, at: Date): Promise<string | null> {
      const courier = await activeCourier(userId);
      if (courier.availability === 'offline') {
        throw new AppError(409, 'NOT_ON_SHIFT', 'Clock in to share your location');
      }
      await locations.set(courier.id, location, at);
      const job = await db.delivery.findFirst({
        where: { courierId: courier.id, status: { in: ACTIVE } },
        select: { id: true },
      });
      return job?.id ?? null;
    },

    async acceptOffer(userId: string, offerId: string): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const offer = await db.deliveryOffer.findFirst({
        where: { id: offerId, courierId: courier.id },
      });
      if (!offer) throw new NotFoundError('Offer not found');
      await exclusive(offer.deliveryId, () =>
        commit(async (tx) => {
          const at = now();
          const current = await tx.deliveryOffer.findUniqueOrThrow({ where: { id: offerId } });
          if (current.status !== 'pending' || current.expiresAt <= at) {
            throw new AppError(409, 'OFFER_GONE', 'This offer has expired');
          }
          const d = await lockRow(tx, offer.deliveryId);
          if (d.status !== 'pending_assignment') {
            throw new AppError(409, 'OFFER_GONE', 'This job has gone to someone else');
          }
          const me = await tx.courier.findUniqueOrThrow({ where: { id: courier.id } });
          if (me.availability !== 'available') {
            throw new AppError(409, 'NOT_AVAILABLE', 'Go online to take jobs');
          }
          await tx.deliveryOffer.update({
            where: { id: offerId },
            data: { status: 'accepted', respondedAt: at },
          });
          await withdrawOffers(tx, d.id, at);
          const toPickup =
            current.etaSeconds ?? baseSeconds(null, current.distanceKm ?? 3, me.vehicle);
          const pickupEtaAt = new Date(at.getTime() + toPickup * 1000);
          const leaveAt = Math.max(pickupEtaAt.getTime(), d.readyAt.getTime());
          const zone = d.zoneId ? await tx.zone.findUnique({ where: { id: d.zoneId } }) : null;
          const trip =
            baseSeconds(null, d.distanceKm, me.vehicle) * (await zoneFactor(tx, zone, at));
          const dropoffEtaAt = new Date(leaveAt + Math.round(trip) * 1000);
          const moved = await moveDelivery(
            tx,
            d,
            'assigned',
            at,
            { courierId: me.id, assignedAt: at, pickupEtaAt, dropoffEtaAt },
            me.name,
          );
          return {
            value: null,
            events: [
              ...moved.events,
              createEvent(
                deliveryAssigned,
                {
                  ...deliveryRef(d),
                  courierId: me.id,
                  courierName: me.name,
                  courierPhone: me.phone,
                  vehicle: me.vehicle,
                  pickupEtaAt: pickupEtaAt.toISOString(),
                  dropoffEtaAt: dropoffEtaAt.toISOString(),
                  manual: false,
                },
                deliveryMeta(d),
              ),
              ...(await changeAvailability(tx, me, 'on_delivery', at, null)),
            ],
          };
        }),
      );
      return work(userId);
    },

    async declineOffer(userId: string, offerId: string): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const { count } = await db.deliveryOffer.updateMany({
        where: { id: offerId, courierId: courier.id, status: 'pending' },
        data: { status: 'declined', respondedAt: now() },
      });
      if (count > 0) kick();
      return work(userId);
    },

    async arrivedAtPickup(userId: string, deliveryId: string): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['assigned'], 'You’ve already marked your arrival');
      const at = now();
      await commit(async (tx) => {
        const moved = await moveDelivery(
          tx,
          d,
          'courier_at_pickup',
          at,
          { arrivedPickupAt: at },
          courier.name,
        );
        return { value: null, events: moved.events };
      });
      return work(userId);
    },

    async pickedUp(userId: string, deliveryId: string): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['assigned', 'courier_at_pickup'], 'This order is already picked up');
      const at = now();
      const zone = d.zoneId ? await db.zone.findUnique({ where: { id: d.zoneId } }) : null;
      const trip = await estimate(
        point(d.pickupLat, d.pickupLng),
        point(d.dropoffLat, d.dropoffLng),
        courier.vehicle,
        zone,
        at,
      );
      const dropoffEtaAt = new Date(at.getTime() + trip.seconds * 1000);
      await commit(async (tx) => {
        const moved = await moveDelivery(
          tx,
          d,
          'picked_up',
          at,
          {
            pickedUpAt: at,
            arrivedPickupAt: d.arrivedPickupAt ?? at,
            dropoffEtaAt,
            tripBaseSeconds: trip.base,
          },
          courier.name,
        );
        return {
          value: null,
          events: [
            ...moved.events,
            createEvent(
              deliveryPickedUp,
              {
                ...deliveryRef(d),
                courierId: courier.id,
                courierName: courier.name,
                at: at.toISOString(),
                dropoffEtaAt: dropoffEtaAt.toISOString(),
              },
              deliveryMeta(d),
            ),
          ],
        };
      });
      return work(userId);
    },

    async arrivedAtDropoff(userId: string, deliveryId: string): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['picked_up'], 'Pick the order up first');
      const at = now();
      await commit(async (tx) => {
        const moved = await moveDelivery(
          tx,
          d,
          'courier_at_dropoff',
          at,
          { arrivedDropoffAt: at },
          courier.name,
        );
        return { value: null, events: moved.events };
      });
      return work(userId);
    },

    async signProofUpload(userId: string, deliveryId: string): Promise<DocumentUploadSignature> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['picked_up', 'courier_at_dropoff'], 'Take the photo at the drop-off');
      return documents.signUpload(`dishpatch/deliveries/${d.id}`);
    },

    async complete(
      userId: string,
      deliveryId: string,
      body: z.output<typeof completeDeliveryBody>,
    ): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['picked_up', 'courier_at_dropoff'], 'Pick the order up first');
      if (documents.enabled && !body.proof) {
        throw new AppError(400, 'PROOF_REQUIRED', 'Take a photo of the order at the door');
      }
      if (body.proof && !body.proof.publicId.startsWith(`dishpatch/deliveries/${d.id}/`)) {
        throw new AppError(400, 'BAD_PROOF', 'That photo wasn’t uploaded for this delivery');
      }
      const at = now();
      await commit(async (tx) => {
        const moved = await moveDelivery(
          tx,
          d,
          'delivered',
          at,
          {
            deliveredAt: at,
            arrivedDropoffAt: d.arrivedDropoffAt ?? at,
            proofPublicId: body.proof?.publicId ?? null,
            proofFormat: body.proof?.format ?? null,
            proofResourceType: body.proof?.resourceType ?? null,
            completionNote: body.note ?? null,
          },
          courier.name,
        );
        // What the trip really took teaches the zone's ETA correction.
        const tripSeconds = d.pickedUpAt
          ? Math.round(((d.arrivedDropoffAt ?? at).getTime() - d.pickedUpAt.getTime()) / 1000)
          : null;
        const zone = d.zoneId ? await tx.zone.findUnique({ where: { id: d.zoneId } }) : null;
        if (zone && d.tripBaseSeconds && tripSeconds !== null && d.pickedUpAt) {
          await learnFactor(tx, zone, d.pickedUpAt, d.tripBaseSeconds, tripSeconds);
        }
        return {
          value: null,
          events: [
            ...moved.events,
            createEvent(
              deliveryCompleted,
              {
                ...deliveryRef(d),
                courierId: courier.id,
                courierName: courier.name,
                at: at.toISOString(),
                hasProof: Boolean(body.proof),
                durationSeconds: d.pickedUpAt
                  ? Math.round((at.getTime() - d.pickedUpAt.getTime()) / 1000)
                  : null,
                distanceKm: Math.round(d.distanceKm * 100) / 100,
                zoneName: zone?.name ?? null,
                zoneSurchargeMinor: zone?.surchargeMinor ?? 0,
              },
              deliveryMeta(d),
            ),
            ...(await freeCourier(tx, courier.id, at)),
          ],
        };
      });
      kick();
      return work(userId);
    },

    async fail(
      userId: string,
      deliveryId: string,
      body: z.output<typeof failDeliveryBody>,
    ): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(
        d,
        ['picked_up', 'courier_at_dropoff'],
        'Before pickup, hand the job back instead',
      );
      const at = now();
      await commit(async (tx) => {
        const moved = await moveDelivery(
          tx,
          d,
          'failed',
          at,
          { failureReason: body.reason, failureNote: body.note ?? null },
          courier.name,
          body.note ?? null,
        );
        return {
          value: null,
          events: [
            ...moved.events,
            createEvent(
              deliveryFailed,
              {
                ...deliveryRef(d),
                courierId: courier.id,
                courierName: courier.name,
                reason: body.reason,
                note: body.note ?? null,
              },
              deliveryMeta(d),
            ),
            ...(await freeCourier(tx, courier.id, at)),
          ],
        };
      });
      kick();
      return work(userId);
    },

    /** The courier can't do it after all (before pickup): back to the pool. */
    async release(userId: string, deliveryId: string, note: string | null): Promise<CourierWork> {
      const courier = await activeCourier(userId);
      const d = await myJob(courier, deliveryId);
      expectStatus(d, ['assigned', 'courier_at_pickup'], 'You’ve already picked this order up');
      await exclusive(d.id, () =>
        commit(async (tx) => {
          const row = await lockRow(tx, d.id);
          const back = await returnToPool(
            tx,
            row,
            now(),
            courier.name,
            note ?? 'Handed back by the courier',
          );
          return { value: null, events: back.events };
        }),
      );
      kick();
      return work(userId);
    },

    // ---- ops ----

    async board(zoneId?: string): Promise<DispatchBoard> {
      const at = now();
      const zone = zoneId ? { zoneId } : {};
      const [unassigned, active, recent, couriers] = await Promise.all([
        db.delivery.findMany({
          where: { status: 'pending_assignment', ...zone },
          include: deliveryInclude,
          orderBy: { readyAt: 'asc' },
        }),
        db.delivery.findMany({
          where: { status: { in: ACTIVE }, ...zone },
          include: deliveryInclude,
          orderBy: { readyAt: 'asc' },
        }),
        db.delivery.findMany({
          where: {
            status: { in: TERMINAL },
            updatedAt: { gte: new Date(at.getTime() - RECENT_MS) },
            ...zone,
          },
          include: deliveryInclude,
          orderBy: { updatedAt: 'desc' },
          take: 50,
        }),
        db.courier.findMany({
          where: { status: 'active', availability: { not: 'offline' }, ...zone },
          include: {
            zone: true,
            assignments: { where: { status: 'clocked_in' }, include: { shift: true } },
            deliveries: { where: { status: { in: ACTIVE } }, select: { id: true } },
            offers: { where: { status: 'pending' }, select: { deliveryId: true } },
          },
          orderBy: { name: 'asc' },
        }),
      ]);
      const located = await locations.get(
        couriers.map((c) => c.id),
        at,
      );
      return {
        unassigned: unassigned.map(toDelivery),
        active: active.map(toDelivery),
        recent: recent.map(toDelivery),
        couriers: couriers.map((c) => {
          const loc = located.get(c.id);
          return {
            id: c.id,
            name: c.name,
            phone: c.phone,
            vehicle: c.vehicle,
            zone: { id: c.zone.id, name: c.zone.name },
            availability: c.availability,
            location: loc ? { lat: loc.lat, lng: loc.lng, at: loc.at.toISOString() } : null,
            deliveryId: c.deliveries[0]?.id ?? null,
            offeredDeliveryId: c.offers[0]?.deliveryId ?? null,
            shiftEndsAt: c.assignments[0]?.shift.endsAt.toISOString() ?? null,
          };
        }),
      };
    },

    async detail(id: string): Promise<DeliveryDetail> {
      const d = await db.delivery.findUnique({
        where: { id },
        include: { ...deliveryInclude, history: true },
      });
      if (!d) throw new NotFoundError('Delivery not found');
      return toDeliveryDetail(d);
    },

    async candidates(id: string): Promise<DispatchCandidate[]> {
      const d = await db.delivery.findUnique({ where: { id }, include: { zone: true } });
      if (!d) throw new NotFoundError('Delivery not found');
      const ranked = await rank(d, await settings(), true);
      return ranked
        .filter((c) => c.courier.id !== d.courierId)
        .map((c) => ({
          courierId: c.courier.id,
          name: c.courier.name,
          vehicle: c.courier.vehicle,
          availability: c.courier.availability,
          distanceKm: c.straightKm === null ? null : Math.round(c.straightKm * 10) / 10,
          etaMinutes: c.etaSeconds === null ? null : Math.max(1, Math.round(c.etaSeconds / 60)),
          score: c.score,
          blocker: c.blocker,
        }));
    },

    /** Ops give a delivery (or move it) to a courier, without an offer. */
    async assign(id: string, courierId: string, actor: OpsActor): Promise<DeliveryDetail> {
      const at = now();
      const courier = await db.courier.findUnique({ where: { id: courierId } });
      if (!courier) throw new NotFoundError('Courier not found');
      const loc = (await locations.get([courier.id], at)).get(courier.id) ?? null;
      const d0 = await db.delivery.findUnique({ where: { id }, include: { zone: true } });
      if (!d0) throw new NotFoundError('Delivery not found');
      const toPickup = loc
        ? await estimate(loc, point(d0.pickupLat, d0.pickupLng), courier.vehicle, d0.zone, at)
        : null;
      await exclusive(id, () =>
        commit(async (tx) => {
          const d = await lockRow(tx, id);
          if (!REASSIGNABLE.includes(d.status)) {
            throw new AppError(409, 'TOO_LATE', 'This order has already left the restaurant');
          }
          if (d.courierId === courierId) return { value: null, events: [] };
          const me = await tx.courier.findUniqueOrThrow({ where: { id: courierId } });
          if (me.status !== 'active' || me.availability !== 'available') {
            throw new AppError(409, 'COURIER_UNAVAILABLE', `${me.name} isn’t available right now`);
          }
          const out: EventEnvelope[] = [];
          if (d.courierId) out.push(...(await freeCourier(tx, d.courierId, at)));
          await withdrawOffers(tx, d.id, at);
          const pickupEtaAt = toPickup ? new Date(at.getTime() + toPickup.seconds * 1000) : null;
          const trip =
            baseSeconds(null, d.distanceKm, me.vehicle) * (await zoneFactor(tx, d0.zone, at));
          const dropoffEtaAt = new Date(
            Math.max(pickupEtaAt?.getTime() ?? at.getTime(), d.readyAt.getTime()) +
              Math.round(trip) * 1000,
          );
          const moved = await moveDelivery(
            tx,
            d,
            'assigned',
            at,
            { courierId: me.id, assignedAt: at, arrivedPickupAt: null, pickupEtaAt, dropoffEtaAt },
            actor.name,
            d.courierId ? 'Reassigned by ops' : 'Assigned by ops',
          );
          out.push(
            ...moved.events,
            createEvent(
              deliveryAssigned,
              {
                ...deliveryRef(d),
                courierId: me.id,
                courierName: me.name,
                courierPhone: me.phone,
                vehicle: me.vehicle,
                pickupEtaAt: pickupEtaAt?.toISOString() ?? null,
                dropoffEtaAt: dropoffEtaAt.toISOString(),
                manual: true,
              },
              deliveryMeta(d),
            ),
            ...(await changeAvailability(tx, me, 'on_delivery', at, null)),
          );
          return { value: null, events: out };
        }),
      );
      return this.detail(id);
    },

    /** Takes a delivery off its courier (before pickup); dispatch offers it again. */
    async unassign(id: string, actor: OpsActor): Promise<DeliveryDetail> {
      await exclusive(id, () =>
        commit(async (tx) => {
          const d = await lockRow(tx, id);
          if (!['assigned', 'courier_at_pickup'].includes(d.status)) {
            throw new AppError(
              409,
              'NOT_ASSIGNED',
              'Only a delivery not yet picked up can be unassigned',
            );
          }
          const back = await returnToPool(tx, d, now(), actor.name, 'Unassigned by ops');
          return { value: null, events: back.events };
        }),
      );
      kick();
      return this.detail(id);
    },

    async proofLink(id: string): Promise<DocumentLink> {
      const d = await db.delivery.findUnique({ where: { id } });
      if (!d?.proofPublicId) throw new NotFoundError('No photo for this delivery');
      return documents.link({
        publicId: d.proofPublicId,
        format: d.proofFormat ?? 'jpg',
        resourceType: d.proofResourceType ?? 'image',
      });
    },

    async setSettings(body: DispatchSettingsBody, actor: OpsActor): Promise<DispatchSettings> {
      const value = dispatchSettingsBody.parse(body);
      await db.dispatchSettings.upsert({
        where: { id: 1 },
        create: {
          id: 1,
          settings: value as unknown as Prisma.InputJsonValue,
          updatedBy: actor.name,
        },
        update: { settings: value as unknown as Prisma.InputJsonValue, updatedBy: actor.name },
      });
      cached = null;
      return value;
    },
  };
}

export type Dispatch = ReturnType<typeof createDispatch>;
