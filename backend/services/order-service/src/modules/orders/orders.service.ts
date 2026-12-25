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
  deliveryFeeFor,
  roadKmFor,
  ORDER_STATUSES,
  type BranchLookup,
  type CustomerOrder,
  type CustomerOrderPage,
  type customerOrdersQuery,
  type DeliveryAddress,
  type DeliveryQuote,
  type deliveryQuoteBody,
  type GeoPoint,
  type Address,
  type PaymentOptions,
  type EventEnvelope,
  type listOrdersQuery,
  type Order,
  type OrderDetail,
  type orderBody,
  type OrderPage,
  type OrderPayment,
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
  /** The customer pays by card before the restaurant gets it. */
  payOnline?: boolean;
  /** The delivery fee they agreed to. */
  deliveryFeeMinor?: number | null;
}

export const DEFAULT_SETTINGS = { autoAccept: false, acceptTimeoutMinutes: 5 };

const MINUTE = 60_000;
const include = { items: true } as const;

/** Unpaid orders lapse after this (Stripe's pages stay open for at least 30 minutes). */
const PAYMENT_WINDOW_MS = 35 * MINUTE;
/** How long an order may go without a payment page (Stripe couldn't be reached) before it lapses. */
const PAGE_WINDOW_MS = 10 * MINUTE;
/** Pending payments and refunds are looked at this often, in case a webhook got lost. */
const PAYMENT_CHECK_MS = MINUTE;
/** Orders the restaurant has: paid, or with nothing to pay online. */
const REACHED_RESTAURANT = {
  paymentStatus: { notIn: ['pending', 'expired'] },
} satisfies Prisma.OrderWhereInput;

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

const placed = (order: Order, paymentUrl: string | null = null): Placement['order'] => ({
  id: order.id,
  number: order.number,
  status: order.status,
  totalMinor: order.totalMinor,
  currency: order.currency,
  paymentUrl,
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
  payments,
  storefrontUrl,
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
      where: { id, organizationId: tenant.organization.id, ...REACHED_RESTAURANT },
      include,
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!canAccessBranch(tenant, order.branchId)) {
      throw new ForbiddenError('This order belongs to another branch');
    }
    return order;
  }

  /** The restaurant's Stripe account, if customers can pay it online. */
  const accountFor = (branch: BranchLookup) =>
    payments.enabled ? (branch.stripeAccountId ?? null) : null;

  /** Finds where to deliver and checks the branch delivers there. */
  async function locate(
    branch: BranchLookup,
    given: GeoPoint | undefined,
    address: Address | undefined,
  ): Promise<{ location: GeoPoint; distanceKm: number }> {
    const location = given ?? (address ? await merchant.geocode(address) : null);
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
    return { location, distanceKm: distance };
  }

  async function deliveryFor(
    input: OrderInput,
    branch: BranchLookup,
  ): Promise<{ address: DeliveryAddress; distanceKm: number } | null> {
    if (input.fulfillment === 'pickup' || !input.deliveryAddress) return null;
    const { location: given, instructions, ...address } = input.deliveryAddress;
    const found = await locate(branch, given, address);
    return {
      address: {
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        postalCode: address.postalCode,
        country: address.country,
        location: found.location,
        instructions,
      },
      distanceKm: found.distanceKm,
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
      if (order.paymentStatus === 'paid') {
        // The payment sweep gives the money back.
        data.paymentStatus = 'refunding';
        data.paymentCheckAt = at;
      }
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

  /** The restaurant gets a new order: tells everyone, and accepts it if the branch does so. */
  async function deliverToRestaurant(
    tx: Tx,
    order: OrderWithItems,
    autoAccept: boolean,
  ): Promise<Order> {
    let result = toOrder(order);
    const emitted = [createdEvent(result, order.reviewToken!)];
    if (autoAccept) {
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
  }

  /** The page to pay an order on (the same one every time). */
  async function paymentPage(order: OrderWithItems): Promise<string> {
    if (order.paymentUrl) return order.paymentUrl;
    const back = `${storefrontUrl}/pay/${order.paymentToken}`;
    try {
      const page = await payments.createCheckout({
        orderId: order.id,
        lines: [
          ...order.items.map((item) => ({
            name: item.name,
            quantity: item.quantity,
            unitPriceMinor: item.unitPriceMinor,
          })),
          ...(order.deliveryFeeMinor > 0
            ? [{ name: 'Delivery', quantity: 1, unitPriceMinor: order.deliveryFeeMinor }]
            : []),
        ],
        accountId: order.paymentAccountId,
        platformFeeMinor: order.deliveryFeeMinor,
        currency: order.currency,
        label: `${order.restaurantName ?? 'Restaurant'} order #${order.number}`,
        email: order.customerEmail,
        paidUrl: back,
        cancelUrl: `${back}?cancelled=1`,
        expiresAt: new Date(order.createdAt.getTime() + PAYMENT_WINDOW_MS),
      });
      await db.order.update({
        where: { id: order.id },
        data: { checkoutSessionId: page.id, paymentUrl: page.url },
      });
      return page.url;
    } catch (err) {
      logger.warn({ err, orderId: order.id }, 'Could not open a payment page');
      throw new AppError(
        503,
        'PAYMENT_UNAVAILABLE',
        'We couldn’t open the payment page. You haven’t been charged. Try again.',
      );
    }
  }

  /** An earlier submission of the same order. */
  async function replay(order: OrderWithItems): Promise<Placement> {
    if (order.paymentStatus === 'expired') {
      throw new AppError(409, 'PAYMENT_EXPIRED', 'This order wasn’t paid in time. Order again.');
    }
    const paymentUrl = order.paymentStatus === 'pending' ? await paymentPage(order) : null;
    return { order: placed(toOrder(order), paymentUrl), replayed: true };
  }

  /** Paid: from now on it is an order like any other. Repeats change nothing. */
  async function markPaid(id: string, intentId: string | null): Promise<void> {
    const found = await db.order.findUniqueOrThrow({ where: { id } });
    const settings = await settingsOf(found.branchId);
    const at = now();
    const result = await db.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, paymentStatus: 'pending' },
        data: {
          paymentStatus: 'paid',
          paymentIntentId: intentId,
          paymentCheckAt: null,
          paymentUrl: null,
          createdAt: at,
          acceptBy: new Date(at.getTime() + settings.acceptTimeoutMinutes * MINUTE),
        },
      });
      if (count === 0) return null;
      await tx.orderTransition.updateMany({
        where: { orderId: id, fromStatus: null },
        data: { createdAt: at },
      });
      const order = await tx.order.findUniqueOrThrow({ where: { id }, include });
      return deliverToRestaurant(tx, order, settings.autoAccept);
    });
    if (result) await announce(result);
  }

  /** Nobody paid: the order ends without the restaurant ever seeing it. */
  async function lapse(id: string): Promise<void> {
    const at = now();
    await db.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, paymentStatus: 'pending' },
        data: {
          paymentStatus: 'expired',
          status: 'cancelled',
          paymentCheckAt: null,
          paymentUrl: null,
        },
      });
      if (count === 0) return;
      await tx.orderTransition.create({
        data: {
          orderId: id,
          fromStatus: 'received',
          toStatus: 'cancelled',
          note: 'Not paid in time',
          actorKind: SYSTEM.kind,
          actorId: SYSTEM.id,
          actorName: SYSTEM.name,
          createdAt: at,
        },
      });
    });
  }

  /** Asks the provider what became of a pending payment, and acts on it. */
  async function checkPayment(id: string): Promise<void> {
    const order = await db.order.findUnique({ where: { id } });
    if (order?.paymentStatus !== 'pending') return;
    if (!order.checkoutSessionId) {
      if (now().getTime() - order.createdAt.getTime() > PAGE_WINDOW_MS) await lapse(id);
      return;
    }
    const checkout = await payments.checkout(order.checkoutSessionId, order.paymentAccountId);
    if (checkout.paid) await markPaid(id, checkout.intentId);
    else if (checkout.state === 'expired') await lapse(id);
  }

  async function refund(id: string): Promise<void> {
    const order = await db.order.findUnique({ where: { id } });
    if (order?.paymentStatus !== 'refunding') return;
    if (!order.paymentIntentId) throw new Error('Paid order without a payment to refund');
    await payments.refund({
      orderId: id,
      intentId: order.paymentIntentId,
      accountId: order.paymentAccountId,
      platformFeeMinor: order.deliveryFeeMinor,
    });
    await db.order.updateMany({
      where: { id, paymentStatus: 'refunding' },
      data: { paymentStatus: 'refunded', paymentCheckAt: null },
    });
    await announce(toOrder(await db.order.findUniqueOrThrow({ where: { id }, include })));
  }

  return {
    checkPayment,

    async paymentOptions(branchId: string): Promise<PaymentOptions> {
      const branch = await merchant.branch(branchId);
      if (!branch) throw new NotFoundError('Branch not found');
      return { online: accountFor(branch) !== null };
    },

    /** What delivery there costs a customer paying online. */
    async deliveryQuote(
      branchId: string,
      to: z.output<typeof deliveryQuoteBody>,
    ): Promise<DeliveryQuote> {
      const branch = await merchant.branch(branchId);
      if (!branch) throw new NotFoundError('Branch not found');
      const { distanceKm } = await locate(branch, to.location, to.address);
      return {
        distanceKm: Number(roadKmFor(distanceKm).toFixed(2)),
        feeMinor: deliveryFeeFor(distanceKm),
      };
    },

    /** What the customer sees when they come back from the payment page. */
    async payment(token: string): Promise<OrderPayment> {
      const find = () => db.order.findUnique({ where: { paymentToken: token } });
      let order = await find();
      if (!order) throw new NotFoundError('This payment link doesn’t work');
      if (order.paymentStatus === 'pending') {
        // The webhook may not have arrived yet (or isn't set up).
        await checkPayment(order.id).catch((err: unknown) =>
          logger.warn({ err, orderId: order!.id }, 'Could not check a payment'),
        );
        order = (await find())!;
      }
      return {
        orderId: order.id,
        orderNumber: order.number,
        orderStatus: order.status,
        branchId: order.branchId,
        restaurantName: order.restaurantName,
        totalMinor: order.totalMinor,
        currency: order.currency,
        status: order.paymentStatus,
        paymentUrl: order.paymentStatus === 'pending' ? order.paymentUrl : null,
      };
    },

    /**
     * Settles pending payments nobody reported, lapses unpaid orders and makes refunds. Safe to run
     * on every instance: each order is claimed for a while first.
     */
    async sweepPayments(): Promise<void> {
      if (!payments.enabled) return;
      const at = now();
      const due = await db.order.findMany({
        where: {
          paymentStatus: { in: ['pending', 'refunding'] },
          paymentCheckAt: { lte: at },
        },
        select: { id: true, paymentStatus: true, paymentCheckAt: true },
        orderBy: { paymentCheckAt: 'asc' },
        take: 50,
      });
      for (const { id, paymentStatus, paymentCheckAt } of due) {
        const { count } = await db.order.updateMany({
          where: { id, paymentStatus, paymentCheckAt },
          data: { paymentCheckAt: new Date(at.getTime() + PAYMENT_CHECK_MS) },
        });
        if (count === 0) continue;
        await (paymentStatus === 'refunding' ? refund(id) : checkPayment(id)).catch(
          (err: unknown) =>
            logger.warn({ err, orderId: id, paymentStatus }, 'Payment not settled; trying again'),
        );
      }
    },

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
        if (existing) return replay(existing);
      }

      const accountId = accountFor(branch);
      if (intake.payOnline && !accountId) {
        throw new AppError(
          409,
          'PAYMENT_UNAVAILABLE',
          'This restaurant doesn’t take online payments right now',
        );
      }
      const delivery = await deliveryFor(input, branch);
      const address = delivery?.address ?? null;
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
      const secret = () => randomBytes(24).toString('base64url');
      // Free orders have nothing to pay.
      const payFirst = Boolean(intake.payOnline) && cart.subtotalMinor > 0;
      const deliveryFeeMinor = payFirst && delivery ? deliveryFeeFor(delivery.distanceKm) : 0;
      if (
        payFirst &&
        typeof intake.deliveryFeeMinor === 'number' &&
        intake.deliveryFeeMinor !== deliveryFeeMinor
      ) {
        throw new AppError(
          409,
          'DELIVERY_FEE_CHANGED',
          'The delivery fee has changed. Check the new total and try again.',
        );
      }
      const created: { order: Order } | { unpaid: OrderWithItems } | { winner: OrderWithItems } =
        await db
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
                deliveryFeeMinor,
                totalMinor: cart.subtotalMinor + deliveryFeeMinor,
                prepTimeMinutes: Math.max(cart.prepTimeMinutes, 1),
                menuVersion: cart.menuVersion,
                ...(payFirst
                  ? {
                      paymentStatus: 'pending' as const,
                      paymentToken: secret(),
                      paymentAccountId: accountId,
                      paymentCheckAt: new Date(at.getTime() + PAYMENT_CHECK_MS),
                    }
                  : { acceptBy: new Date(at.getTime() + settings.acceptTimeoutMinutes * MINUTE) }),
                externalRef: input.externalRef ?? null,
                idempotencyKey: key,
                reviewToken: secret(),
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
            // The restaurant hears about it once it's paid.
            if (payFirst) return { unpaid: order };
            return { order: await deliverToRestaurant(tx, order, settings.autoAccept) };
          })
          .catch(async (err: unknown) => {
            // Two identical submissions raced: return the one that won.
            if (
              key &&
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === 'P2002'
            ) {
              const winner = await db.order.findUnique({
                where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: key } },
                include,
              });
              if (winner) return { winner };
            }
            throw err;
          });

      if ('winner' in created) return replay(created.winner);
      if ('unpaid' in created) {
        const paymentUrl = await paymentPage(created.unpaid);
        return { order: placed(toOrder(created.unpaid), paymentUrl), replayed: false };
      }
      await announce(created.order);
      return { order: placed(created.order), replayed: false };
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
          paymentStatus: { not: 'expired' },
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
        ...REACHED_RESTAURANT,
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
