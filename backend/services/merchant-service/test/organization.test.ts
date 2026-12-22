import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { as, resetDatabase, setup, token, tokenFromInvitation, user } from './helpers.js';

const databaseUrl = inject('databaseUrl');

const address = (line1: string) => ({ line1, city: 'London', country: 'United Kingdom' });
const branch = (name: string, line1 = `${name} Street 1`) => ({
  name,
  address: address(line1),
  deliveryRadiusKm: 3,
  timezone: 'Europe/London',
  serviceHours: [
    { day: 1, opens: '11:00', closes: '15:00' },
    { day: 1, opens: '17:00', closes: '22:00' },
  ],
});

describe.skipIf(!databaseUrl)('organization module (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = user('Olivia');
  const manager = user('Marco');
  const stranger = user('Sasha');

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.emails.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  async function organizationWithTwoBranches() {
    const org = await api().post('/organizations').set(as(owner)).send({ name: 'Pasta Place' });
    expect(org.status).toBe(201);
    const scope = { id: org.body.id as string, role: 'org_owner' as const };
    const a = await api().post('/branches').set(as(owner, scope)).send(branch('Soho'));
    const b = await api().post('/branches').set(as(owner, scope)).send(branch('Camden'));
    expect([a.status, b.status]).toEqual([201, 201]);
    return {
      orgId: org.body.id as string,
      scope,
      branchA: a.body.id as string,
      branchB: b.body.id,
    };
  }

  /** Owner invites `who` as manager of branch A; they accept. */
  async function inviteManager(orgId: string, branchA: string) {
    const invite = await api()
      .post('/invitations')
      .set(as(owner, { id: orgId, role: 'org_owner' }))
      .send({ email: manager.email, role: 'branch_manager', branchId: branchA });
    expect(invite.status).toBe(201);

    const inviteToken = tokenFromInvitation(ctx.emails, manager.email);
    const preview = await api()
      .get(`/invitations/lookup/${inviteToken}`)
      .set(HEADERS.internalToken, token);
    expect(preview.body).toMatchObject({
      organizationName: 'Pasta Place',
      role: 'branch_manager',
      branchName: 'Soho',
      expired: false,
    });

    const accepted = await api()
      .post('/invitations/accept')
      .set(as(manager))
      .send({ token: inviteToken });
    expect(accepted.status).toBe(201);
    return { id: orgId, role: 'branch_manager' as const, branchId: branchA };
  }

  it('creates an organization with its owner, and lists it for them', async () => {
    const { orgId } = await organizationWithTwoBranches();
    const mine = await api().get('/organizations').set(as(owner));
    expect(mine.body).toEqual([
      expect.objectContaining({
        id: orgId,
        name: 'Pasta Place',
        role: 'org_owner',
        branchId: null,
      }),
    ]);
    const outbox = await ctx.db.outboxEvent.findMany({ orderBy: { createdAt: 'asc' } });
    expect(outbox.map((e) => e.eventType).sort()).toEqual(
      [
        'branch.created',
        'branch.created',
        'membership.changed',
        'organization.created',
        'subscription.created',
      ].sort(),
    );
  });

  it('stores branches with location and service hours, and updates them', async () => {
    const { scope, branchA } = await organizationWithTwoBranches();
    const got = await api().get(`/branches/${branchA}`).set(as(owner, scope));
    expect(got.body).toMatchObject({
      name: 'Soho',
      location: { lat: 51.5072, lng: -0.1276 },
      serviceHours: [
        { day: 1, opens: '11:00', closes: '15:00' },
        { day: 1, opens: '17:00', closes: '22:00' },
      ],
    });

    const hours = await api()
      .put(`/branches/${branchA}/service-hours`)
      .set(as(owner, scope))
      .send([{ day: 5, opens: '12:00', closes: '23:00' }]);
    expect(hours.body.serviceHours).toEqual([{ day: 5, opens: '12:00', closes: '23:00' }]);
    expect(await ctx.db.outboxEvent.count({ where: { eventType: 'branch.updated' } })).toBe(1);

    const overlapping = await api()
      .put(`/branches/${branchA}/service-hours`)
      .set(as(owner, scope))
      .send([
        { day: 5, opens: '12:00', closes: '18:00' },
        { day: 5, opens: '17:00', closes: '23:00' },
      ]);
    expect(overlapping.status).toBe(400);
  });

  it('refuses an address the geocoder cannot find', async () => {
    const { scope } = await organizationWithTwoBranches();
    ctx.unknownAddresses.add('Nowhere Lane 0');
    const res = await api()
      .post('/branches')
      .set(as(owner, scope))
      .send(branch('Ghost', 'Nowhere Lane 0'));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ADDRESS_NOT_FOUND');
  });

  it('limits an invited branch manager to their own branch', async () => {
    const { orgId, branchA, branchB } = await organizationWithTwoBranches();
    const scope = await inviteManager(orgId, branchA);

    const mine = await api().get('/organizations').set(as(manager));
    expect(mine.body[0]).toMatchObject({ role: 'branch_manager', branchName: 'Soho' });

    const list = await api().get('/branches').set(as(manager, scope));
    expect(list.body.map((b: { id: string }) => b.id)).toEqual([branchA]);
    expect((await api().get(`/branches/${branchA}`).set(as(manager, scope))).status).toBe(200);
    expect((await api().get(`/branches/${branchB}`).set(as(manager, scope))).status).toBe(403);
    expect(
      (await api().patch(`/branches/${branchB}`).set(as(manager, scope)).send({ name: 'Mine' }))
        .status,
    ).toBe(403);
    expect(
      (await api().patch(`/branches/${branchA}`).set(as(manager, scope)).send({ name: 'Soho 2' }))
        .status,
    ).toBe(200);
    expect((await api().post('/branches').set(as(manager, scope)).send(branch('New'))).status).toBe(
      403,
    );

    // Team: only their branch, and only staff for it.
    const members = await api().get('/members').set(as(manager, scope));
    expect(members.body.map((m: { email: string }) => m.email)).toEqual([manager.email]);
    const staffElsewhere = await api()
      .post('/invitations')
      .set(as(manager, scope))
      .send({ email: 'cook@example.com', role: 'branch_staff', branchId: branchB });
    expect(staffElsewhere.status).toBe(403);
    const anotherManager = await api()
      .post('/invitations')
      .set(as(manager, scope))
      .send({ email: 'cook@example.com', role: 'branch_manager', branchId: branchA });
    expect(anotherManager.status).toBe(403);
    const staff = await api()
      .post('/invitations')
      .set(as(manager, scope))
      .send({ email: 'cook@example.com', role: 'branch_staff', branchId: branchA });
    expect(staff.status).toBe(201);
  });

  it('hides other organizations’ branches', async () => {
    const { branchA } = await organizationWithTwoBranches();
    const other = await api().post('/organizations').set(as(stranger)).send({ name: 'Taco Town' });
    const scope = { id: other.body.id as string, role: 'org_owner' as const };
    expect((await api().get(`/branches/${branchA}`).set(as(stranger, scope))).status).toBe(404);
    expect((await api().get('/branches').set(as(stranger, scope))).body).toEqual([]);
  });

  it('only accepts an invitation for the address it was sent to', async () => {
    const { orgId, branchA } = await organizationWithTwoBranches();
    await api()
      .post('/invitations')
      .set(as(owner, { id: orgId, role: 'org_owner' }))
      .send({ email: manager.email, role: 'branch_manager', branchId: branchA });
    const res = await api()
      .post('/invitations/accept')
      .set(as(stranger))
      .send({ token: tokenFromInvitation(ctx.emails, manager.email) });
    expect(res.status).toBe(403);
  });

  it('keeps at least one owner, and clears cached memberships on change', async () => {
    const { orgId, branchA } = await organizationWithTwoBranches();
    const scope = { id: orgId, role: 'org_owner' as const };
    const members = await api().get('/members').set(as(owner, scope));
    const ownerMembership = members.body[0].id as string;

    const demote = await api()
      .patch(`/members/${ownerMembership}`)
      .set(as(owner, scope))
      .send({ role: 'branch_staff', branchId: branchA });
    expect(demote.status).toBe(409);
    expect((await api().delete(`/members/${ownerMembership}`).set(as(owner, scope))).status).toBe(
      409,
    );

    await inviteManager(orgId, branchA);
    const managerMembership = (await api().get('/members').set(as(owner, scope))).body.find(
      (m: { email: string }) => m.email === manager.email,
    ).id;
    ctx.forgottenMemberships.length = 0;
    const removed = await api().delete(`/members/${managerMembership}`).set(as(owner, scope));
    expect(removed.status).toBe(204);
    expect(ctx.forgottenMemberships).toEqual([`${manager.userId}:${orgId}`]);
  });

  it('answers the gateway’s membership lookup', async () => {
    const { orgId } = await organizationWithTwoBranches();
    const internal = { [HEADERS.internalToken]: token };
    const found = await api().get(`/internal/memberships/${owner.userId}/${orgId}`).set(internal);
    expect(found.body).toEqual({ role: 'org_owner', branchId: null });
    const missing = await api()
      .get(`/internal/memberships/${stranger.userId}/${orgId}`)
      .set(internal);
    expect(missing.status).toBe(404);
  });

  it('lists every organization for platform admins only', async () => {
    const { orgId } = await organizationWithTwoBranches();
    expect((await api().get('/admin/organizations').set(as(owner))).status).toBe(403);
    const admin = await api()
      .get('/admin/organizations')
      .set(as(stranger, undefined, 'platform_admin'));
    expect(admin.status).toBe(200);
    expect(admin.body).toEqual([
      expect.objectContaining({ id: orgId, branchCount: 2, memberCount: 1 }),
    ]);
  });
});
