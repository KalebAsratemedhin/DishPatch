import { cacheKey, type Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { CourierPosition } from '@dishpatch/contracts';

/** What open tracking pages hear about a delivery. */
export type LiveUpdate =
  | { type: 'position'; position: CourierPosition }
  /** Its status, courier or ETA changed: read it again. */
  | { type: 'changed' };

type Listener = (update: LiveUpdate) => void;

/**
 * Fan-out of courier movements and delivery changes to open tracking streams, per delivery. High
 * volume and only worth something now, so it goes over Redis pub/sub rather than RabbitMQ.
 */
export interface LiveDeliveries {
  publish(deliveryId: string, update: LiveUpdate): Promise<void>;
  /** Returns the unsubscribe function. */
  subscribe(deliveryId: string, listener: Listener): Promise<() => void>;
}

const channel = (deliveryId: string) => cacheKey('logistics', 'live', deliveryId);

export function createRedisLiveDeliveries(
  redis: Redis,
  logger: Logger,
): LiveDeliveries & { close(): Promise<void> } {
  // A connection in subscriber mode can't run other commands: use its own.
  const subscriber = redis.duplicate();
  const listeners = new Map<string, Set<Listener>>();

  subscriber.on('message', (name: string, message: string) => {
    const set = listeners.get(name.split(':').at(-1)!);
    if (!set) return;
    const update = JSON.parse(message) as LiveUpdate;
    for (const listener of set) listener(update);
  });
  subscriber.on('error', (err) => logger.warn({ err: err.message }, 'Live tracking Redis error'));

  return {
    async publish(deliveryId, update) {
      await redis.publish(channel(deliveryId), JSON.stringify(update));
    },
    async subscribe(deliveryId, listener) {
      const set = listeners.get(deliveryId) ?? new Set<Listener>();
      const first = set.size === 0;
      set.add(listener);
      listeners.set(deliveryId, set);
      if (first) await subscriber.subscribe(channel(deliveryId));
      return () => {
        set.delete(listener);
        if (set.size === 0 && listeners.get(deliveryId) === set) {
          listeners.delete(deliveryId);
          subscriber.unsubscribe(channel(deliveryId)).catch(() => undefined);
        }
      };
    },
    async close() {
      await subscriber.quit();
    },
  };
}

/** One process only (tests). */
export function createMemoryLiveDeliveries(): LiveDeliveries {
  const listeners = new Map<string, Set<Listener>>();
  return {
    async publish(deliveryId, update) {
      for (const listener of listeners.get(deliveryId) ?? []) listener(update);
    },
    async subscribe(deliveryId, listener) {
      const set = listeners.get(deliveryId) ?? new Set();
      listeners.set(deliveryId, set);
      set.add(listener);
      return () => void set.delete(listener);
    },
  };
}
