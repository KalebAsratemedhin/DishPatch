import { cacheKey, type Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { Order } from '@dishpatch/contracts';

type Listener = (order: Order) => void;

/**
 * Fan-out of order changes to open board streams, per organization. With Redis pub/sub every
 * instance of order-service sees every change, whichever instance made it.
 */
export interface LiveOrders {
  publish(order: Order): Promise<void>;
  /** Returns the unsubscribe function. */
  subscribe(organizationId: string, listener: Listener): Promise<() => void>;
}

const channel = (organizationId: string) => cacheKey('order', 'live', organizationId);

export function createRedisLiveOrders(redis: Redis, logger: Logger): LiveOrders {
  // A connection in subscriber mode can't run other commands: use its own.
  const subscriber = redis.duplicate();
  const listeners = new Map<string, Set<Listener>>();

  subscriber.on('message', (name: string, message: string) => {
    const organizationId = name.split(':').at(-1)!;
    const set = listeners.get(organizationId);
    if (!set) return;
    const order = JSON.parse(message) as Order;
    for (const listener of set) listener(order);
  });
  subscriber.on('error', (err) => logger.warn({ err: err.message }, 'Live orders Redis error'));

  return {
    async publish(order) {
      await redis.publish(channel(order.organizationId), JSON.stringify(order));
    },
    async subscribe(organizationId, listener) {
      let set = listeners.get(organizationId);
      if (!set) {
        set = new Set();
        listeners.set(organizationId, set);
        await subscriber.subscribe(channel(organizationId));
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(organizationId) === set) {
          listeners.delete(organizationId);
          subscriber.unsubscribe(channel(organizationId)).catch(() => undefined);
        }
      };
    },
  };
}

/** One process only (tests). */
export function createInMemoryLiveOrders(): LiveOrders {
  const listeners = new Map<string, Set<Listener>>();
  return {
    async publish(order) {
      for (const listener of listeners.get(order.organizationId) ?? []) listener(order);
    },
    async subscribe(organizationId, listener) {
      const set = listeners.get(organizationId) ?? new Set();
      listeners.set(organizationId, set);
      set.add(listener);
      return () => void set.delete(listener);
    },
  };
}
