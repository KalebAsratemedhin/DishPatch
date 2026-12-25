import { randomBytes } from 'node:crypto';
import {
  AppError,
  canAccessBranch,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  visibleBranchId,
  type Tenant,
} from '@dishpatch/common';
import {
  ACTIVE_DELIVERY_STATUSES,
  ACTIVE_ORDER_STATUSES,
  canTransition,
  ORDER_STATUSES,
  type BranchLookup,
  type CustomerOrder,
  type CustomerOrderPage,
  type customerOrdersQuery,
  type DeliveryAddress,
  type EventEnvelope,
  type listOrdersQuery,
  type Order,
  type OrderDetail,
  type orderBody,
  type OrderPage,
  type OrderSettings,
  type orderSettingsBody,
  type OrderStatus,
  type PlacedOrder,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { SYSTEM, type OrderActor } from './actors.js';
import type { OrdersDeps } from './deps.js';
import { createdEvent, prepTimeEvent, transitionEvents } from './events.js';
import { distanceKm } from './geo.js';
import { toCustomerOrder, toDetail, toOrder, type OrderWithItems } from './mappers.js';

type Tx = Prisma.TransactionClient;
type OrderInput = Omit<z.output<typeof orderBody>, 'externalRef'> & { externalRef?: string | null };

/** Where an order came from, and how to de-duplicate it. */
export interface Intake {
  channel: string;
  actor: OrderActor;
  /** Retried submissions with the same key return the first order. */
  idempotencyKey?: string | null;
  /** The signed-in storefront customer placing it, if any. */
  customerId?: string | null;
}

export const DEFAULT_SETTINGS = { autoAccept: false, acceptTimeoutMinutes: 5 };

const MINUTE = 60_000;
const include = { items: true } as const;

export class OrderInvalidError extends AppError {
  constructor(message: string, details?: unknown, code = 'ORDER_INVALID') {
    super(422, code, message, details);
  }
}

/** The result of placing an order; `replayed` when an earlier identical submission is returned. */
export interface Placement {
  order: PlacedOrder & { detail: Order };
  replayed: boolean;
}

const placed = (order: Order): Placement['order'] => ({
  id: order.id,
  number: order.number,
  status: order.status,
  totalMinor: order.totalMinor,
  currency: order.currency,
  detail: order,
});

/** A listing cursor: the last order's creation time and id. */
const encodeCursor = (order: { createdAt: Date; id: string }) =>
  Buffer.from(`${order.createdAt.toISOString()}|${order.id}`).toString('base64url');
function decodeCursor(cursor: string) {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const date = new Date(at ?? '');
  if (!id || Number.isNaN(date.getTime())) throw new AppError(400, 'BAD_CURSOR', 'Invalid cursor');
  return { createdAt: date, id };
}

export function createOrdersService({
  db,
  events,
  merchant,
  live,
  logger,
  now = () => new Date(),
}: OrdersDeps) {
  /** After a commit: wake the relay and push the change to open boards (best effort). */
  async function announce(order: Order) {
    events.notify();
    await live
      .publish(order)
      .catch((err: unknown) => logger.warn({ err, orderId: order.id }, 'Live push failed'));
  }

  async function branchFor(tenant: Tenant, branchId: string): Promise<BranchLookup> {
    const branch = await merchant.branch(branchId);
    if (!branch || branch.organizationId !== tenant.organization.id) {
      throw new NotFoundError('Branch not found');
    }
    if (!canAccessBranch(tenant, branch.id)) {
      throw new ForbiddenError('You can only work with your own branch');
    }
    return branch;
  }

  async function settingsOf(branchId: string) {
    const row = await db.branchOrderSettings.findUnique({ where: { branchId } });
    return row ?? DEFAULT_SETTINGS;
  }

  async function loadOrder(tenant: Tenant, id: string) {
    const order = await db.order.findFirst({
      where: { id, organizationId: tenant.organization.id },
      include,
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!canAccessBranch(tenant, order.branchId)) {
      throw new ForbiddenError('This order belongs to another branch');
    }
    return order;
  }

  /** Locates a delivery address and checks the branch delivers there. */
  async function deliveryAddressFor(
    input: OrderInput,
    branch: BranchLookup,
  ): Promise<DeliveryAddress | null> {
    if (input.fulfillment === 'pickup' || !input.deliveryAddress) return null;
    const { location: given, instructions, ...address } = input.deliveryAddress;
    const location = given ?? (await merchant.geocode(address));
    if (!location) {
      throw new OrderInvalidError(
        'We could not find the delivery address on the map. Check it, or send its coordinates.',
        undefined,
        'ADDRESS_NOT_FOUND',
      );
    }
    const distance = distanceKm(branch.location, location);
    if (distance > branch.deliveryRadiusKm) {
      throw new OrderInvalidError(
        `This address is ${distance.toFixed(1)} km away; ${branch.name} delivers within ${branch.deliveryRadiusKm} km.`,
        { distanceKm: Number(distance.toFixed(2)), deliveryRadiusKm: branch.deliveryRadiusKm },
        'OUT_OF_DELIVERY_AREA',
      );
    }
    return {
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      postalCode: address.postalCode,
      country: address.country,
      location,
      instructions,
    };
  }

  /** Records a status change (only if the order is still in `from`) with its history and events. */
  async function applyTransition(
    tx: Tx,
    order: OrderWithItems,
    to: OrderStatus,
    actor: OrderActor,
    reason: string | null,
    automatic = false,
  ): Promise<{ order: Order; events: EventEnvelope[] }> {
    const at = now();
    const data: Prisma.OrderUpdateManyMutationInput = { status: to };
    if (to === 'accepted') {
      data.acceptedAt = at;
      data.readyAt = new Date(at.getTime() + order.prepTimeMinutes * MINUTE);
      data.acceptBy = null;
    } else if (to === 'ready_for_pickup') {
      data.readyAt = at;
    } else if (to === 'rejected' || to === 'cancelled') {
      data.acceptBy = null;
    }
    // Conditional on the current status: two people tapping at once can't both win.
    const { count } = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data,
    });
    if (count === 0) {
      throw new ConflictError('This order changed meanwhile. Refresh and try again.');
    }
    await tx.orderTransition.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: to,
        note: reason,
        actorKind: actor.kind,
        actorId: actor.id,
        actorName: actor.name,
        createdAt: at,
      },
    });
    const updated = toOrder(await tx.order.findUniqueOrThrow({ where: { id: order.id }, include }));
    return {
      order: updated,
      events: transitionEvents(updated, order.status, reason, at, automatic, {
        restaurantName: order.restaurantName,
        branchName: order.branchName,
      }),
    };
  }

  function checkTransition(order: OrderWithItems, to: OrderStatus) {
    const allowed =
      canTransition(order.status, to) &&
      // Customers collect pickup orders themselves: "picked up" is the end for them.
      !(order.fulfillment === 'pickup' && order.status === 'picked_up');
    if (
      allowed &&
      order.fulfillment === 'delivery' &&
      ['picked_up', 'delivered', 'failed'].includes(to) &&
      (ACTIVE_DELIVERY_STATUSES as readonly string[]).includes(order.deliveryStatus ?? '')
    ) {
      throw new AppError(
        409,
        'COURIER_ON_IT',
        'A Dishpatch courier has this delivery: it moves on as they pick it up and drop it off',
      );
    }
    if (!allowed) {
      throw new AppError(
        409,
        'INVALID_TRANSITION',
        `An order that is ${order.status.replaceAll('_', ' ')} can’t become ${to.replaceAll('_', ' ')}`,
      );
    }
  }

  return {
    /** After a commit made elsewhere (event consumers): wake the relay, push to boards. */
    announce,

    /**
     * Applies a delivery event (logistics) inside the consumer's transaction: stores what the
     * restaurant should see, then walks the order through `steps` where the lifecycle allows
     * (e.g. ready_for_pickup → picked_up when the courier collects it). Returns null for an
     * unknown order.
     */
    async applyDelivery(
      tx: Tx,
      orderId: string,
      fields: Prisma.OrderUpdateInput,
      steps: OrderStatus[] = [],
      actor: OrderActor = SYSTEM,
      reason: string | null = null,
    ): Promise<{ order: Order; events: EventEnvelope[] } | null> {
      const found = await tx.order.findUnique({ where: { id: orderId }, include });
      if (!found) return null;
      let current = await tx.order.update({ where: { id: orderId }, data: fields, include });
      const events: EventEnvelope[] = [];
      for (const step of steps) {
        if (!canTransition(current.status, step)) continue;
        const changed = await applyTransition(tx, current, step, actor, reason, true);
        events.push(...changed.events);
        current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include });
      }
      if (events.length > 0) await addToOutbox(tx, events);
      return { order: toOrder(current), events };
    },

    /**
     * Places an order from any channel: prices it from the live menu (merchant), checks the
     * delivery area, numbers it, and accepts it at once when the branch auto-accepts.
     * `tenant` is null for the public ordering API (the branch decides the organization).
     */
    async place(tenant: Tenant | null, input: OrderInput, intake: Intake): Promise<Placement> {
      const branch = tenant
        ? await branchFor(tenant, input.branchId)
        : await merchant.branch(input.branchId);
      if (!branch) throw new NotFoundError('Branch not found');
      const organizationId = branch.organizationId;

      const key = intake.idempotencyKey ? `${intake.channel}:${intake.idempotencyKey}` : null;
      if (key) {
        const existing = await db.order.findUnique({
          where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: key } },
          include,
        });
        if (existing) return { order: placed(toOrder(existing)), replayed: true };
      }

      const address = await deliveryAddressFor(input, branch);
      const cart = await merchant.validateCart({
        branchId: branch.id,
        items: input.items.map(({ itemId, quantity, optionIds }) => ({
          itemId,
          quantity,
          optionIds,
        })),
      });
      if (!cart.valid) {
        throw new OrderInvalidError(cart.problems[0]?.message ?? 'This order can’t be placed', {
          problems: cart.problems,
        });
      }

      const settings = await settingsOf(branch.id);
      const at = now();
      const reviewToken = randomBytes(24).toString('base64url');
      const created = await db
        .$transaction(async (tx) => {
          const counter = await tx.orderCounter.upsert({
            where: { branchId: branch.id },
            create: { branchId: branch.id, last: 1 },
            update: { last: { increment: 1 } },
          });
          const order = await tx.order.create({
            data: {
              organizationId,
              branchId: branch.id,
              number: counter.last,
              channel: intake.channel,
              status: 'received',
              fulfillment: input.fulfillment,
              customerName: input.customer.name,
              customerPhone: input.customer.phone,
              customerEmail: input.customer.email,
              customerId: intake.customerId ?? null,
              restaurantName: branch.organizationName,
              branchName: branch.name,
              deliveryAddress: address
                ? (address as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
              notes: input.notes,
              currency: cart.currency,
              subtotalMinor: cart.subtotalMinor,
              totalMinor: cart.subtotalMinor,
              prepTimeMinutes: Math.max(cart.prepTimeMinutes, 1),
              menuVersion: cart.menuVersion,
              acceptBy: new Date(at.getTime() + settings.acceptTimeoutMinutes * MINUTE),
              externalRef: input.externalRef ?? null,
              idempotencyKey: key,
              reviewToken,
              createdAt: at,
              items: {
                create: cart.lines.map((line, position) => ({
                  position,
                  itemId: line.itemId,
                  name: line.name,
                  quantity: line.quantity,
                  unitPriceMinor: line.unitPriceMinor,
                  lineTotalMinor: line.lineTotalMinor,
                  options: line.options as unknown as Prisma.InputJsonValue,
                  notes: input.items[position]?.notes ?? null,
                })),
              },
              history: {
                create: {
                  toStatus: 'received',
                  note: `Placed via ${intake.channel}`,
                  actorKind: intake.actor.kind,
                  actorId: intake.actor.id,
                  actorName: intake.actor.name,
                  createdAt: at,
                },
              },
            },
            include,
          });
          const dto = toOrder(order);
          const emitted = [createdEvent(dto, reviewToken)];
          let result = dto;
          if (settings.autoAccept) {
            const accepted = await applyTransition(
              tx,
              order,
              'accepted',
              SYSTEM,
              'Accepted automatically',
            );
            result = accepted.order;
            emitted.push(...accepted.events);
          }
          await addToOutbox(tx, emitted);
          return result;
        })
        .catch(async (err: unknown) => {
          // Two identical submissions raced: return the one that won.
          if (key && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            const winner = await db.order.findUnique({
              where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: key } },
              include,
            });
            if (winner) return { replayedOrder: toOrder(winner) };
          }
          throw err;
        });

      if ('replayedOrder' in created)
        return { order: placed(created.replayedOrder), replayed: true };
      await announce(created);
      return { order: placed(created), replayed: false };
    },

    async get(tenant: Tenant, id: string): Promise<OrderDetail> {
      await loadOrder(tenant, id);
      const order = await db.order.findUniqueOrThrow({
        where: { id },
        include: { items: true, history: true },
      });
      return toDetail(order);
    },

    /** Newest first, filtered; managers and staff see their branch only. */
    /** A customer's own orders, newest first. */
    async listForCustomer(
      customerId: string,
      query: z.output<typeof customerOrdersQuery>,
    ): Promise<CustomerOrderPage> {
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      const rows = await db.order.findMany({
        where: {
          customerId,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        include: { items: true, history: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const reviews = await db.review.findMany({
        where: { customerId, organizationId: { in: page.map((o) => o.organizationId) } },
        include: { dishes: true },
      });
      const reviewOf = new Map(reviews.map((r) => [r.organizationId, r]));
      return {
        orders: page.map((order) =>
          toCustomerOrder(order, reviewOf.get(order.organizationId) ?? null, now()),
        ),
        nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    /** One of a customer's orders; someone else's reads as not found. */
    async getForCustomer(customerId: string, orderId: string): Promise<CustomerOrder> {
      const order = await db.order.findFirst({
        where: { id: orderId, customerId },
        include: { items: true, history: true },
      });
      if (!order) throw new NotFoundError('Order not found');
      const review = await db.review.findUnique({
        where: {
          customerId_organizationId: { customerId, organizationId: order.organizationId },
        },
        include: { dishes: true },
      });
      return toCustomerOrder(order, review, now());
    },

    async list(tenant: Tenant, query: z.output<typeof listOrdersQuery>): Promise<OrderPage> {
      const only = visibleBranchId(tenant);
      if (query.branchId && !canAccessBranch(tenant, query.branchId)) {
        throw new ForbiddenError('You can only see your own branch');
      }
      const statuses =
        query.status === 'active'
          ? [...ACTIVE_ORDER_STATUSES]
          : query.status
            ? query.status
                .split(',')
                .filter((s): s is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(s))
            : undefined;
      const q = query.q?.replace(/^#/, '');
      const where: Prisma.OrderWhereInput = {
        organizationId: tenant.organization.id,
        ...(query.branchId || only ? { branchId: query.branchId ?? only } : {}),
        ...(statuses ? { status: { in: statuses } } : {}),
        ...(query.channel
          ? query.channel === 'partner'
            ? { channel: { startsWith: 'partner:' } }
            : { channel: query.channel }
          : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lt: new Date(query.to) } : {}),
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                ...(/^\d{1,9}$/.test(q) ? [{ number: Number(q) }] : []),
                { customerName: { contains: q, mode: 'insensitive' as const } },
                { customerPhone: { contains: q } },
                { customerEmail: { contains: q, mode: 'insensitive' as const } },
                { externalRef: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      const rows = await db.order.findMany({
        where: cursor
          ? {
              AND: [
                where,
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : where,
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      return {
        orders: page.map(toOrder),
        nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    /** Moves an order along its lifecycle (accept, reject, ready, cancel…). */
    async transition(
      tenant: Tenant,
      id: string,
      to: OrderStatus,
      actor: OrderActor,
      reason: string | null,
    ): Promise<Order> {
      const order = await loadOrder(tenant, id);
      checkTransition(order, to);
      const result = await db.$transaction(async (tx) => {
        const changed = await applyTransition(tx, order, to, actor, reason);
        await addToOutbox(tx, changed.events);
        return changed.order;
      });
      await announce(result);
      return result;
    },

    /** Changes the expected prep time; once accepted, moves the ready time with it. */
    async setPrepTime(
      tenant: Tenant,
      id: string,
      minutes: number,
      actor: OrderActor,
    ): Promise<Order> {
      const order = await loadOrder(tenant, id);
      if (!['received', 'accepted', 'preparing'].includes(order.status)) {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          'Prep time can only change before the order is ready',
        );
      }
      const result = await db.$transaction(async (tx) => {
        const readyAt = order.acceptedAt
          ? new Date(order.acceptedAt.getTime() + minutes * MINUTE)
          : null;
        const { count } = await tx.order.updateMany({
          where: { id, status: order.status },
          data: { prepTimeMinutes: minutes, ...(readyAt ? { readyAt } : {}) },
        });
        if (count === 0)
          throw new ConflictError('This order changed meanwhile. Refresh and try again.');
        await tx.orderTransition.create({
          data: {
            orderId: id,
            fromStatus: order.status,
            toStatus: order.status,
            note: `Prep time ${order.prepTimeMinutes} → ${minutes} min`,
            actorKind: actor.kind,
            actorId: actor.id,
            actorName: actor.name,
            createdAt: now(),
          },
        });
        const updated = toOrder(await tx.order.findUniqueOrThrow({ where: { id }, include }));
        if (updated.readyAt) await addToOutbox(tx, [prepTimeEvent(updated)]);
        return updated;
      });
      await announce(result);
      return result;
    },

    /** Rejects orders nobody accepted in time. Safe to run on every instance at once. */
    async expireUnaccepted(): Promise<number> {
      const due = await db.order.findMany({
        where: { status: 'received', acceptBy: { lte: now() } },
        include,
        take: 100,
        orderBy: { acceptBy: 'asc' },
      });
      let expired = 0;
      for (const order of due) {
        try {
          const result = await db.$transaction(async (tx) => {
            const changed = await applyTransition(
              tx,
              order,
              'rejected',
              SYSTEM,
              'Not accepted in time',
              true,
            );
            await addToOutbox(tx, changed.events);
            return changed.order;
          });
          expired += 1;
          await announce(result);
        } catch (err) {
          // Accepted (or expired by another instance) meanwhile.
          if (!(err instanceof ConflictError)) throw err;
        }
      }
      return expired;
    },

    async getSettings(tenant: Tenant, branchId: string): Promise<OrderSettings> {
      const branch = await branchFor(tenant, branchId);
      const settings = await settingsOf(branch.id);
      return {
        branchId: branch.id,
        autoAccept: settings.autoAccept,
        acceptTimeoutMinutes: settings.acceptTimeoutMinutes,
      };
    },

    async setSettings(
      tenant: Tenant,
      branchId: string,
      input: z.output<typeof orderSettingsBody>,
    ): Promise<OrderSettings> {
      const branch = await branchFor(tenant, branchId);
      const row = await db.branchOrderSettings.upsert({
        where: { branchId: branch.id },
        create: { branchId: branch.id, organizationId: branch.organizationId, ...input },
        update: input,
      });
      return {
        branchId: row.branchId,
        autoAccept: row.autoAccept,
        acceptTimeoutMinutes: row.acceptTimeoutMinutes,
      };
    },
  };
}

export type OrdersService = ReturnType<typeof createOrdersService>;
