import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { cacheAside, cacheKey, createRedis, rateLimit, withLock } from '../src/index.js';

describe('cacheKey', () => {
  it('namespaces keys', () => {
    expect(cacheKey('merchant', 'menu', 42)).toBe('dishpatch:merchant:menu:42');
  });
});

// Integration tests run when REDIS_URL is set (CI and local docker compose).
const url = process.env.REDIS_URL;

describe.skipIf(!url)('with Redis', () => {
  const redis = createRedis(url ?? '', 'cache-test');
  const key = (name: string) => cacheKey('test', randomUUID(), name);

  afterAll(async () => {
    await redis.quit();
  });

  it('caches loader results', async () => {
    const k = key('aside');
    let calls = 0;
    const loader = async () => ({ value: ++calls });

    expect(await cacheAside(redis, k, 30, loader)).toEqual({ value: 1 });
    expect(await cacheAside(redis, k, 30, loader)).toEqual({ value: 1 });
    expect(calls).toBe(1);
  });

  it('allows only one lock holder at a time', async () => {
    const k = key('lock');
    const inner = await withLock(redis, k, 5_000, async () =>
      withLock(redis, k, 5_000, async () => 'x'),
    );
    expect(inner).toEqual({ acquired: true, value: { acquired: false } });

    // Released afterwards.
    expect(await withLock(redis, k, 5_000, async () => 'again')).toEqual({
      acquired: true,
      value: 'again',
    });
  });

  it('rate limits within a window', async () => {
    const k = key('rate');
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(redis, k, 3, 60));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]?.remaining).toBe(0);
  });
});
