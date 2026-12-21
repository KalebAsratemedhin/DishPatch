import { ValidationError } from '@dishpatch/common';
import { orderBody, type OrderBody } from '@dishpatch/contracts';
import { z } from 'zod';

/**
 * Per-partner payload adapters: each turns a partner's own order format into Dishpatch's.
 * Partners post to /partners/<name>/orders with an API key holding orders:write; their order id
 * becomes the idempotency key, so webhook retries never create duplicates.
 */
export interface PartnerAdapter {
  /** Shown in the channel, e.g. partner:generic-webhook. */
  name: string;
  toOrder(payload: unknown): { order: OrderBody; externalRef: string };
}

/**
 * A flat webhook format many ordering platforms resemble (snake_case, one object per line). An
 * example of an adapter; real partners get their own next to it.
 */
const genericPayload = z.object({
  order_id: z.string().min(1).max(100),
  store_id: z.uuid(),
  type: z.enum(['delivery', 'pickup']),
  customer: z.object({
    name: z.string(),
    phone: z.string().optional(),
    email: z.string().optional(),
  }),
  delivery: z
    .object({
      street: z.string(),
      unit: z.string().optional(),
      city: z.string(),
      postcode: z.string().optional(),
      country: z.string(),
      lat: z.number().optional(),
      lng: z.number().optional(),
      instructions: z.string().optional(),
    })
    .optional(),
  lines: z.array(
    z.object({
      item_id: z.uuid(),
      qty: z.number().int(),
      modifier_ids: z.array(z.uuid()).optional(),
      note: z.string().optional(),
    }),
  ),
  note: z.string().optional(),
});

const genericWebhook: PartnerAdapter = {
  name: 'generic-webhook',
  toOrder(payload) {
    const parsed = genericPayload.safeParse(payload);
    if (!parsed.success) throw new ValidationError(z.treeifyError(parsed.error));
    const p = parsed.data;
    const d = p.delivery;
    return {
      externalRef: p.order_id,
      order: {
        branchId: p.store_id,
        fulfillment: p.type,
        customer: { name: p.customer.name, phone: p.customer.phone, email: p.customer.email },
        deliveryAddress: d
          ? {
              line1: d.street,
              line2: d.unit,
              city: d.city,
              postalCode: d.postcode,
              country: d.country,
              location:
                d.lat !== undefined && d.lng !== undefined ? { lat: d.lat, lng: d.lng } : undefined,
              instructions: d.instructions,
            }
          : null,
        items: p.lines.map((line) => ({
          itemId: line.item_id,
          quantity: line.qty,
          optionIds: line.modifier_ids ?? [],
          notes: line.note,
        })),
        notes: p.note,
        externalRef: p.order_id,
      },
    };
  },
};

/** Dishpatch's own format (the same body as POST /orders). */
const dishpatch: PartnerAdapter = {
  name: 'dishpatch',
  toOrder(payload) {
    const parsed = orderBody.safeParse(payload);
    if (!parsed.success) throw new ValidationError(z.treeifyError(parsed.error));
    if (!parsed.data.externalRef) {
      throw new ValidationError(undefined, 'externalRef is required for partner orders');
    }
    return { order: payload as OrderBody, externalRef: parsed.data.externalRef };
  },
};

export const PARTNER_ADAPTERS: Record<string, PartnerAdapter> = {
  [genericWebhook.name]: genericWebhook,
  [dishpatch.name]: dishpatch,
};
