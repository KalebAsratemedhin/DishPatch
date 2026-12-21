import type {
  DeliveryAddress,
  Order as OrderDto,
  OrderDetail,
  OrderHistoryEntry,
  OrderLineOption,
  OrderActorKind,
} from '@dishpatch/contracts';
import type { Order, OrderItem, OrderTransition } from '../../generated/prisma/client.js';

export type OrderWithItems = Order & { items: OrderItem[] };

export const toOrder = (order: OrderWithItems): OrderDto => ({
  id: order.id,
  number: order.number,
  organizationId: order.organizationId,
  branchId: order.branchId,
  channel: order.channel,
  status: order.status,
  fulfillment: order.fulfillment,
  customer: { name: order.customerName, phone: order.customerPhone, email: order.customerEmail },
  deliveryAddress: (order.deliveryAddress as DeliveryAddress | null) ?? null,
  notes: order.notes,
  items: [...order.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      itemId: item.itemId,
      name: item.name,
      quantity: item.quantity,
      unitPriceMinor: item.unitPriceMinor,
      lineTotalMinor: item.lineTotalMinor,
      options: item.options as unknown as OrderLineOption[],
      notes: item.notes,
    })),
  currency: order.currency,
  subtotalMinor: order.subtotalMinor,
  totalMinor: order.totalMinor,
  prepTimeMinutes: order.prepTimeMinutes,
  acceptBy: order.acceptBy?.toISOString() ?? null,
  acceptedAt: order.acceptedAt?.toISOString() ?? null,
  readyAt: order.readyAt?.toISOString() ?? null,
  externalRef: order.externalRef,
  menuVersion: order.menuVersion,
  createdAt: order.createdAt.toISOString(),
  updatedAt: order.updatedAt.toISOString(),
});

export const toHistoryEntry = (row: OrderTransition): OrderHistoryEntry => ({
  id: row.id,
  from: row.fromStatus,
  to: row.toStatus,
  note: row.note,
  actor: { kind: row.actorKind as OrderActorKind, id: row.actorId, name: row.actorName },
  at: row.createdAt.toISOString(),
});

export const toDetail = (order: OrderWithItems & { history: OrderTransition[] }): OrderDetail => ({
  ...toOrder(order),
  history: [...order.history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(toHistoryEntry),
});
