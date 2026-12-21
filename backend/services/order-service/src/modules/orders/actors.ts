import type { Actor, OrderActorKind } from '@dishpatch/contracts';

/** Who made a change, as recorded in the order's history. */
export interface OrderActor {
  kind: OrderActorKind;
  id: string | null;
  name: string | null;
}

export const SYSTEM: OrderActor = { kind: 'system', id: null, name: 'Dishpatch' };

export const CUSTOMER = (name: string): OrderActor => ({ kind: 'customer', id: null, name });

export function fromActor(actor: Actor): OrderActor {
  return actor.kind === 'user'
    ? { kind: 'user', id: actor.userId, name: actor.name }
    : { kind: 'api_key', id: actor.apiKeyId, name: 'API key' };
}
