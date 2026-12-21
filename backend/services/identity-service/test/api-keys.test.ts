import { HEADERS, type Actor } from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { asActor, resetDatabase, setup, token } from './helpers.js';

const databaseUrl = inject('databaseUrl');
const orgId = '11111111-1111-4111-8111-111111111111';

const member = (role: 'org_owner' | 'branch_manager'): Actor => ({
  kind: 'user',
  userId: '22222222-2222-4222-8222-222222222222',
  sessionId: 's',
  email: 'owner@example.com',
  name: 'Owner',
  emailVerified: true,
  platformRole: null,
  organization: { id: orgId, role, branchId: role === 'org_owner' ? null : 'b' },
});

describe.skipIf(!databaseUrl)('API keys (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const internal = { [HEADERS.internalToken]: token };

  beforeEach(() => resetDatabase(ctx.db));
  afterAll(() => ctx.db.$disconnect());

  it('lets owners create, list, verify and revoke keys', async () => {
    const created = await api()
      .post('/api-keys')
      .set(asActor(member('org_owner')))
      .send({ name: 'POS integration', scopes: ['orders:write'] });
    expect(created.status).toBe(201);
    expect(created.body.key).toMatch(/^dpk_[0-9a-f]{8}_/);

    const list = await api()
      .get('/api-keys')
      .set(asActor(member('org_owner')));
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).not.toHaveProperty('key');

    const verified = await api()
      .post('/internal/api-keys/verify')
      .set(internal)
      .send({ key: created.body.key });
    expect(verified.body).toEqual({
      apiKeyId: created.body.id,
      organizationId: orgId,
      scopes: ['orders:write'],
    });

    const revoked = await api()
      .delete(`/api-keys/${created.body.id}`)
      .set(asActor(member('org_owner')));
    expect(revoked.status).toBe(204);
    expect(ctx.forgottenKeys).toHaveLength(1);
    const after = await api()
      .post('/internal/api-keys/verify')
      .set(internal)
      .send({ key: created.body.key });
    expect(after.status).toBe(401);
  });

  it('refuses managers and tampered keys', async () => {
    const res = await api()
      .post('/api-keys')
      .set(asActor(member('branch_manager')))
      .send({ name: 'x', scopes: ['orders:read'] });
    expect(res.status).toBe(403);

    const created = await api()
      .post('/api-keys')
      .set(asActor(member('org_owner')))
      .send({ name: 'x', scopes: ['orders:read'] });
    const tampered = `${created.body.key.slice(0, -2)}xx`;
    const verify = await api()
      .post('/internal/api-keys/verify')
      .set(internal)
      .send({ key: tampered });
    expect(verify.status).toBe(401);
  });
});
