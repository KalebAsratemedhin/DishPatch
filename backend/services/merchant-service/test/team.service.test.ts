import { ConflictError, ForbiddenError, type Tenant } from '@dishpatch/common';
import type { UserActor } from '@dishpatch/contracts';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { assertMayInvite } from '../src/modules/organization/team/invitations.service.js';
import { resetDatabase, setup, tokenFromInvitation, user, type TestUser } from './helpers.js';

const actor = (who: TestUser): UserActor => ({
  kind: 'user',
  userId: who.userId,
  sessionId: 'session',
  email: who.email,
  name: who.name,
  emailVerified: true,
  platformRole: null,
  organization: null,
});

const tenant = (
  who: TestUser,
  organization: Tenant['organization'],
): Tenant & { actor: UserActor } => ({
  actor: { ...actor(who), organization },
  organization,
});

describe('assertMayInvite', () => {
  const branchA = '00000000-0000-4000-8000-0000000000aa';
  const branchB = '00000000-0000-4000-8000-0000000000bb';
  const manager = tenant(user('Marco'), { id: 'org', role: 'branch_manager', branchId: branchA });
  const owner = tenant(user('Olivia'), { id: 'org', role: 'org_owner', branchId: null });

  it('lets owners invite anyone anywhere', () => {
    expect(() => assertMayInvite(owner, { role: 'org_owner', branchId: null })).not.toThrow();
    expect(() =>
      assertMayInvite(owner, { role: 'branch_manager', branchId: branchB }),
    ).not.toThrow();
  });

  it('lets managers invite staff to their own branch only', () => {
    expect(() =>
      assertMayInvite(manager, { role: 'branch_staff', branchId: branchA }),
    ).not.toThrow();
    expect(() => assertMayInvite(manager, { role: 'branch_staff', branchId: branchB })).toThrow(
      ForbiddenError,
    );
    expect(() => assertMayInvite(manager, { role: 'branch_manager', branchId: branchA })).toThrow(
      ForbiddenError,
    );
  });
});

const databaseUrl = inject('databaseUrl');

describe.skipIf(!databaseUrl)('team services (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const { organizations, branches, members, invitations } = ctx.services;
  const olivia = user('Olivia');
  const marco = user('Marco');
  const sasha = user('Sasha');

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.emails.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  async function pastaPlace() {
    const org = await organizations.create(actor(olivia), { name: 'Pasta Place' });
    const owner = tenant(olivia, { id: org.id, role: 'org_owner', branchId: null });
    const soho = await branches.create(owner, {
      name: 'Soho',
      address: { line1: '10 Greek Street', city: 'London', country: 'United Kingdom' },
      deliveryRadiusKm: 3,
      timezone: 'Europe/London',
      serviceHours: [],
    });
    return { org, owner, soho };
  }

  it('invites, refuses the wrong account, and admits the invited one', async () => {
    const { org, owner, soho } = await pastaPlace();
    await invitations.invite(owner, {
      email: marco.email,
      role: 'branch_manager',
      branchId: soho.id,
    });
    const token = tokenFromInvitation(ctx.emails, marco.email);

    await expect(invitations.accept(actor(sasha), token)).rejects.toThrow(ForbiddenError);
    expect(await invitations.accept(actor(marco), token)).toEqual({ organizationId: org.id });
    expect(await members.lookup(marco.userId, org.id)).toEqual({
      role: 'branch_manager',
      branchId: soho.id,
    });
    expect(ctx.forgottenMemberships).toContain(`${marco.userId}:${org.id}`);
  });

  it('keeps the last owner', async () => {
    const { owner } = await pastaPlace();
    const [me] = await members.list(owner);
    await expect(members.remove(owner, me!.id)).rejects.toThrow(ConflictError);
    await expect(
      members.update(owner, me!.id, { role: 'branch_staff', branchId: null }),
    ).rejects.toThrow(ConflictError);
  });
});
