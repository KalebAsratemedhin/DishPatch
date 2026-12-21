import type { Actor, OrderActorKind } from '@dishpatch/contracts';

/** Who made a change, as recorded in the order's history. */
export interface OrderActor {
  kind: OrderActorKind;
  id: string | null;
  name: string | null;
}

export const SYSTEM: OrderActor = { kind: 'system', id: null, name: 'Dishpatch' };

/** A customer: signed in (with their account id) or a guest. */
export const CUSTOMER = (name: string, customerId: string | null = null): OrderActor => ({
  kind: 'customer',
  id: customerId,
  name,
});

export function fromActor(actor: Actor): OrderActor {
  switch (actor.kind) {
    case 'user':
      return { kind: 'user', id: actor.userId, name: actor.name };
    case 'api_key':
      return { kind: 'api_key', id: actor.apiKeyId, name: 'API key' };
    case 'customer':
      return CUSTOMER(actor.name, actor.customerId);
  }
}
