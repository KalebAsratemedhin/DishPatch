import { AppError, UnauthorizedError, ValidationError } from '@dishpatch/common';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { resetDatabase, setup, tokenFromEmail } from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe.skipIf(!databaseUrl)('identity services (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const { auth, apiKeys } = ctx.services;
  const olivia = { name: 'Olivia', email: 'olivia@example.com', password: 'correct horse battery' };

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.emails.length = 0;
    ctx.revokedSessions.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  it('rotates refresh tokens and treats a quick reuse as a conflict, not theft', async () => {
    const first = await auth.register(olivia);
    const second = await auth.refresh(first.refresh.refreshToken);
    expect(second.refresh.sessionId).toBe(first.refresh.sessionId);

    const reuse = auth.refresh(first.refresh.refreshToken);
    await expect(reuse).rejects.toThrow(AppError);
    await expect(reuse).rejects.toMatchObject({ code: 'REFRESH_CONFLICT' });
    expect(ctx.revokedSessions).toEqual([]);
  });

  it('ends every session on a password reset, and the link works once', async () => {
    const session = await auth.register(olivia);
    await auth.requestPasswordReset(olivia.email);
    const token = tokenFromEmail(ctx.emails, olivia.email);

    await auth.resetPassword(token, 'another long password');
    expect(ctx.revokedSessions).toContain(session.refresh.sessionId);
    await expect(auth.resetPassword(token, 'yet another password')).rejects.toThrow(
      ValidationError,
    );
    await expect(auth.login(olivia)).rejects.toThrow(UnauthorizedError);
    expect(
      (await auth.login({ ...olivia, password: 'another long password' })).user.emailVerified,
    ).toBe(true);
  });

  it('verifies only well-formed, live API keys', async () => {
    const owner = (await auth.register(olivia)).user;
    const organization = {
      id: '11111111-1111-4111-8111-111111111111',
      role: 'org_owner' as const,
      branchId: null,
    };
    const tenant = {
      organization,
      actor: {
        kind: 'user' as const,
        userId: owner.id,
        sessionId: 's',
        email: owner.email,
        name: owner.name,
        emailVerified: false,
        platformRole: null,
        organization,
      },
    };
    const created = await apiKeys.create(tenant, { name: 'POS', scopes: ['branches:read'] });

    expect(await apiKeys.verify(created.key)).toMatchObject({ organizationId: organization.id });
    expect(await apiKeys.verify('not-a-key')).toBeNull();
    expect(await apiKeys.verify(`${created.key}x`)).toBeNull();
    await apiKeys.revoke(tenant, created.id);
    expect(await apiKeys.verify(created.key)).toBeNull();
  });
});
