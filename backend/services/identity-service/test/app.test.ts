import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { setup, token } from './helpers.js';

describe('identity-service app', () => {
  it('serves /health', async () => {
    const res = await request(setup().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('identity-service');
  });

  it('requires the internal token', async () => {
    const res = await request(setup().app).post('/dev/ping').send({});
    expect(res.status).toBe(401);
  });

  it('rejects a forged actor header', async () => {
    const res = await request(setup().app)
      .get('/me')
      .set(HEADERS.internalToken, token)
      .set(HEADERS.actor, Buffer.from('{"kind":"user"}').toString('base64url'))
      .set(HEADERS.actorSignature, 'forged');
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
      producer: 'identity-service',
      payload: { message: 'hello' },
    });
  });
});
