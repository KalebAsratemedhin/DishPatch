import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, createLogger, NotFoundError, validateBody } from '../src/index.js';

const logger = createLogger({ service: 'test', level: 'silent' });
const token = 'test-internal-token-123';

function buildApp(checks = {}) {
  return createApp({
    service: 'test',
    logger,
    internalToken: token,
    readinessChecks: checks,
    routes: (app) => {
      app.get('/things/missing', () => {
        throw new NotFoundError('No such thing');
      });
      app.post('/things', validateBody(z.object({ name: z.string().min(1) })), (req, res) => {
        res.status(201).json(req.body);
      });
    },
  });
}

describe('createApp', () => {
  it('serves /health without a token', async () => {
    const res = await request(buildApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'test' });
  });

  it('reports readiness from dependency checks', async () => {
    const ok = await request(buildApp({ db: async () => undefined })).get('/ready');
    expect(ok.status).toBe(200);

    const failing = await request(
      buildApp({
        db: async () => {
          throw new Error('connection refused');
        },
      }),
    ).get('/ready');
    expect(failing.status).toBe(503);
    expect(failing.body.checks).toEqual({ db: 'connection refused' });
  });

  it('rejects requests without the internal token', async () => {
    const res = await request(buildApp()).get('/things/missing');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('maps AppErrors to JSON responses', async () => {
    const res = await request(buildApp()).get('/things/missing').set(HEADERS.internalToken, token);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: 'No such thing' });
  });

  it('validates request bodies', async () => {
    const app = buildApp();
    const bad = await request(app).post('/things').set(HEADERS.internalToken, token).send({});
    expect(bad.status).toBe(400);

    const good = await request(app)
      .post('/things')
      .set(HEADERS.internalToken, token)
      .send({ name: 'x' });
    expect(good.status).toBe(201);
  });

  it('echoes or creates a correlation id', async () => {
    const echoed = await request(buildApp()).get('/health').set(HEADERS.correlationId, 'abc-123');
    expect(echoed.headers[HEADERS.correlationId]).toBe('abc-123');

    const created = await request(buildApp()).get('/health');
    expect(created.headers[HEADERS.correlationId]).toMatch(/^[0-9a-f-]{36}$/);
  });
});
