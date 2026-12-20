import { createLogger } from '@dishpatch/common';
import { HEADERS, type EventEnvelope } from '@dishpatch/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const token = 'test-internal-token-123';

function setup() {
  const published: EventEnvelope[] = [];
  const app = buildApp({
    logger: createLogger({ service: 'test', level: 'silent' }),
    internalToken: token,
    devRoutes: true,
    events: {
      publish: async (events) => {
        published.push(...events);
      },
    },
  });
  return { app, published };
}

describe('__NAME__-service app', () => {
  it('serves /health', async () => {
    const res = await request(setup().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('__NAME__-service');
  });

  it('requires the internal token', async () => {
    const res = await request(setup().app).post('/dev/ping').send({});
    expect(res.status).toBe(401);
  });

  it('publishes a system.ping event', async () => {
    const { app, published } = setup();
    const res = await request(app)
      .post('/dev/ping')
      .set(HEADERS.internalToken, token)
      .send({ message: 'hello' });

    expect(res.status).toBe(202);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      type: 'system.ping',
      producer: '__NAME__-service',
      payload: { message: 'hello' },
    });
  });
});
