import {
  idParam,
  NotFoundError,
  optionalCustomer,
  parseQuery,
  requireCustomer,
  requireOrgRole,
  requireScope,
  ValidationError,
  validateBody,
  type Tenant,
} from '@dishpatch/common';
import {
  customerOrdersQuery,
  deliveryQuoteBody,
  listOrdersQuery,
  orderBody,
  orderSettingsBody,
  prepTimeBody,
  publicOrderBody,
  transitionBody,
  type Order,
} from '@dishpatch/contracts';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { CUSTOMER, fromActor } from './actors.js';
import type { LiveOrders } from '../../infra/live.js';
import type { OrdersService, Placement } from './orders.service.js';
import { PARTNER_ADAPTERS } from './partners.js';

const orderId = (value: unknown) => idParam(value, 'Order not found');
const branchId = (value: unknown) => idParam(value, 'Branch not found');
const ALL = ['org_owner', 'branch_manager', 'branch_staff'] as const;

const idempotencyKey = (req: Request) => {
  const key = req.get('idempotency-key')?.trim();
  if (key && key.length > 200) throw new ValidationError(undefined, 'Idempotency-Key is too long');
  return key || null;
};

function sendPlacement(res: Response, placement: Placement) {
  if (placement.replayed) res.set('Idempotent-Replayed', 'true');
  const { detail: _detail, ...summary } = placement.order;
  res.status(placement.replayed ? 200 : 201).json(summary);
}

/**
 * Orders for merchants (members of the organization) and partners (API keys: orders:read for
 * reading, orders:write for placing and updating).
 */
export function ordersRoutes(orders: OrdersService, live: LiveOrders) {
  const router = Router();

  /** Phone orders (members) or orders from an API key (channel partner:api). */
  router.post('/orders', validateBody(orderBody), async (req, res) => {
    const tenant = requireScope(req, 'orders:write');
    const channel = tenant.actor.kind === 'user' ? 'phone' : 'partner:api';
    sendPlacement(
      res,
      await orders.place(tenant, req.body, {
        channel,
        actor: fromActor(tenant.actor),
        idempotencyKey: idempotencyKey(req) ?? (req.body.externalRef as string | null),
      }),
    );
  });

  /** A partner's own payload format (see partners.ts). */
  router.post('/partners/:partner/orders', async (req, res) => {
    const tenant = requireScope(req, 'orders:write');
    const adapter = PARTNER_ADAPTERS[String(req.params.partner)];
    if (!adapter) throw new NotFoundError('Unknown partner format');
    const { order, externalRef } = adapter.toOrder(req.body);
    const parsed = orderBody.safeParse(order);
    if (!parsed.success) throw new ValidationError(z.treeifyError(parsed.error));
    sendPlacement(
      res,
      await orders.place(tenant, parsed.data, {
        channel: `partner:${adapter.name}`,
        actor: fromActor(tenant.actor),
        idempotencyKey: externalRef,
      }),
    );
  });

  router.get('/orders', async (req, res) => {
    const tenant = requireScope(req, 'orders:read');
    res.json(await orders.list(tenant, parseQuery(listOrdersQuery, req.query)));
  });

  /**
   * Live order changes (Server-Sent Events, `event: order`), for the board. Optional ?branchId=.
   * The client refetches the board when it (re)connects, so nothing is lost while disconnected.
   */
  router.get('/orders/stream', async (req, res) => {
    const tenant = requireOrgRole(req, ...ALL);
    const only = parseQuery(z.object({ branchId: z.uuid().optional() }), req.query).branchId;
    const visible = visibleFilter(tenant, only);

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Stops proxies (nginx-style) buffering the stream.
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const unsubscribe = await live.subscribe(tenant.organization.id, (order) => {
      if (visible(order)) res.write(`event: order\ndata: ${JSON.stringify({ order })}\n\n`);
    });
    // Comments keep idle connections (and the proxies in between) open.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  router.get('/orders/:id', async (req, res) => {
    res.json(await orders.get(requireScope(req, 'orders:read'), orderId(req.params.id)));
  });

  router.post('/orders/:id/transitions', validateBody(transitionBody), async (req, res) => {
    const tenant = requireScope(req, 'orders:write');
    res.json(
      await orders.transition(
        tenant,
        orderId(req.params.id),
        req.body.to,
        fromActor(tenant.actor),
        req.body.reason,
      ),
    );
  });

  router.patch('/orders/:id/prep-time', validateBody(prepTimeBody), async (req, res) => {
    const tenant = requireScope(req, 'orders:write');
    res.json(
      await orders.setPrepTime(
        tenant,
        orderId(req.params.id),
        req.body.minutes,
        fromActor(tenant.actor),
      ),
    );
  });

  router.get('/branches/:id/order-settings', async (req, res) => {
    res.json(await orders.getSettings(requireOrgRole(req, ...ALL), branchId(req.params.id)));
  });

  router.put('/branches/:id/order-settings', validateBody(orderSettingsBody), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner', 'branch_manager');
    res.json(await orders.setSettings(tenant, branchId(req.params.id), req.body));
  });

  return router;
}

/** Orders a stream may show: the tenant's branch (managers, staff), or the chosen one. */
function visibleFilter(tenant: Tenant, branchId?: string) {
  const own = tenant.organization.role === 'org_owner' ? null : tenant.organization.branchId;
  return (order: Order) =>
    (!own || order.branchId === own) && (!branchId || order.branchId === branchId);
}

/** The public ordering API for the merchant's own website or app: no sign-in. */
export function publicOrdersRoutes(orders: OrdersService) {
  const router = Router();
  router.get('/branches/:id/payment-options', async (req, res) => {
    res.json(await orders.paymentOptions(branchId(req.params.id)));
  });
  router.post('/branches/:id/delivery-quote', validateBody(deliveryQuoteBody), async (req, res) => {
    res.json(await orders.deliveryQuote(branchId(req.params.id), req.body));
  });
  router.post('/branches/:id/orders', validateBody(publicOrderBody), async (req, res) => {
    const { channel, payOnline, deliveryFeeMinor, ...input } = req.body as z.output<
      typeof publicOrderBody
    >;
    // Signed-in storefront customers get the order in their history; guests don't need an account.
    const customer = optionalCustomer(req);
    sendPlacement(
      res,
      await orders.place(
        null,
        { ...input, branchId: branchId(req.params.id) },
        {
          channel,
          actor: CUSTOMER(input.customer.name, customer?.customerId ?? null),
          idempotencyKey: idempotencyKey(req),
          customerId: customer?.customerId ?? null,
          payOnline,
          deliveryFeeMinor,
        },
      ),
    );
  });
  return router;
}

/** A signed-in storefront customer's own orders (the gateway lets customer tokens call these). */
export function customerOrdersRoutes(orders: OrdersService) {
  const router = Router();
  router.get('/customer/orders', async (req, res) => {
    const { customerId } = requireCustomer(req);
    res.json(await orders.listForCustomer(customerId, parseQuery(customerOrdersQuery, req.query)));
  });
  router.get('/customer/orders/:id', async (req, res) => {
    const { customerId } = requireCustomer(req);
    res.json(await orders.getForCustomer(customerId, idParam(req.params.id, 'Order not found')));
  });
  return router;
}
