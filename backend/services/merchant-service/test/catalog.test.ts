import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createCloudinaryImages, parseCloudinaryUrl } from '../src/infra/images.js';
import { endOfLocalDay, isWithin, localTime } from '../src/modules/catalog/schedule.js';
import { as, resetDatabase, setup, token, user } from './helpers.js';

const databaseUrl = inject('databaseUrl');

/** Monday 21 December 2026, noon in London (GMT). */
const MONDAY_NOON = new Date('2026-12-21T12:00:00Z');
const everyDay = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens: '08:00', closes: '23:00' }));

describe('menu schedules', () => {
  it('reads local weekday and time', () => {
    expect(localTime(MONDAY_NOON, 'Europe/London')).toEqual({ day: 1, time: '12:00' });
    expect(localTime(MONDAY_NOON, 'Africa/Addis_Ababa')).toEqual({ day: 1, time: '15:00' });
    expect(localTime(new Date('2026-12-21T23:30:00Z'), 'Asia/Tokyo')).toEqual({
      day: 2,
      time: '08:30',
    });
  });

  it('checks ranges, with 24:00 as the end of the day', () => {
    const late = [{ day: 1, opens: '18:00', closes: '24:00' }];
    expect(isWithin(late, { day: 1, time: '23:59' })).toBe(true);
    expect(isWithin(late, { day: 1, time: '17:59' })).toBe(false);
    expect(isWithin(late, { day: 2, time: '19:00' })).toBe(false);
  });

  it('finds the next local midnight, across time zones and DST', () => {
    expect(endOfLocalDay(MONDAY_NOON, 'Europe/London').toISOString()).toBe(
      '2026-12-22T00:00:00.000Z',
    );
    expect(endOfLocalDay(MONDAY_NOON, 'Africa/Addis_Ababa').toISOString()).toBe(
      '2026-12-21T21:00:00.000Z',
    );
    // 28 March 2027: London moves to BST at 01:00 that night, so midnight after is 23:00 UTC.
    expect(endOfLocalDay(new Date('2027-03-28T10:00:00Z'), 'Europe/London').toISOString()).toBe(
      '2027-03-28T23:00:00.000Z',
    );
  });
});

describe('Cloudinary images', () => {
  it('parses the environment URL', () => {
    expect(parseCloudinaryUrl('cloudinary://key:sec%2Fret@my-cloud')).toEqual({
      cloudName: 'my-cloud',
      apiKey: 'key',
      apiSecret: 'sec/ret',
    });
    expect(parseCloudinaryUrl(undefined)).toBeNull();
    expect(() => parseCloudinaryUrl('https://example.com')).toThrow();
  });

  it('signs uploads into a folder and builds delivery URLs', () => {
    const images = createCloudinaryImages(
      { cloudName: 'demo', apiKey: 'k', apiSecret: 'abcd' },
      () => 1_315_060_510_000,
    );
    const signed = images.signUpload('dishpatch/menu/org');
    expect(signed).toMatchObject({
      uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      apiKey: 'k',
      timestamp: 1_315_060_510,
      folder: 'dishpatch/menu/org',
    });
    expect(signed.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(images.urls('dishpatch/menu/org/pizza')?.thumbUrl).toBe(
      'https://res.cloudinary.com/demo/image/upload/c_fill,w_160,h_160,g_auto,f_auto,q_auto/dishpatch/menu/org/pizza',
    );
  });

  it('is off without credentials', () => {
    const images = createCloudinaryImages(null);
    expect(images.enabled).toBe(false);
    expect(images.urls('x')).toBeNull();
    expect(() => images.signUpload('f')).toThrow(/not set up/);
  });
});

describe.skipIf(!databaseUrl)('catalog module (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = user('Olivia');
  const staff = user('Sam');
  const outsider = user('Otto');

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.menuCache.clear();
    ctx.clock.now = MONDAY_NOON;
  });
  afterAll(() => ctx.db.$disconnect());

  async function outboxTypes() {
    const rows = await ctx.db.outboxEvent.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((row) => row.eventType);
  }

  /** An organization with two branches and a small menu. */
  async function restaurant() {
    const org = await api().post('/organizations').set(as(owner)).send({ name: 'Pasta Place' });
    const scope = { id: org.body.id as string, role: 'org_owner' as const };
    const asOwner = as(owner, scope);
    const branch = (name: string) => ({
      name,
      address: { line1: `${name} Street 1`, city: 'London', country: 'United Kingdom' },
      deliveryRadiusKm: 3,
      timezone: 'Europe/London',
      serviceHours: everyDay,
    });
    const soho = (await api().post('/branches').set(asOwner).send(branch('Soho'))).body
      .id as string;
    const camden = (await api().post('/branches').set(asOwner).send(branch('Camden'))).body
      .id as string;

    await api().put('/catalog/settings').set(asOwner).send({ currency: 'gbp' }).expect(200);
    const mains = await api()
      .post('/catalog/categories')
      .set(asOwner)
      .send({ name: 'Mains' })
      .expect(201);
    const breakfast = await api()
      .post('/catalog/categories')
      .set(asOwner)
      .send({ name: 'Breakfast', schedule: [{ day: 1, opens: '07:00', closes: '11:00' }] })
      .expect(201);
    const size = await api()
      .post('/catalog/modifier-groups')
      .set(asOwner)
      .send({
        name: 'Size',
        minSelect: 1,
        maxSelect: 1,
        options: [{ name: 'Regular' }, { name: 'Large', priceDeltaMinor: 300 }],
      })
      .expect(201);
    const extras = await api()
      .post('/catalog/modifier-groups')
      .set(asOwner)
      .send({
        name: 'Extras',
        maxSelect: 2,
        options: [
          { name: 'Parmesan', priceDeltaMinor: 100 },
          { name: 'Chilli', priceDeltaMinor: 50 },
          { name: 'Truffle', priceDeltaMinor: 400, available: false },
        ],
      })
      .expect(201);
    const pasta = await api()
      .post('/catalog/items')
      .set(asOwner)
      .send({
        categoryId: mains.body.id,
        name: 'Cacio e pepe',
        priceMinor: 1200,
        prepTimeMinutes: 12,
        modifierGroupIds: [size.body.id, extras.body.id],
      })
      .expect(201);
    const salad = await api()
      .post('/catalog/items')
      .set(asOwner)
      .send({ categoryId: mains.body.id, name: 'Salad', priceMinor: 800, prepTimeMinutes: 5 })
      .expect(201);
    const eggs = await api()
      .post('/catalog/items')
      .set(asOwner)
      .send({ categoryId: breakfast.body.id, name: 'Eggs', priceMinor: 700 })
      .expect(201);

    return {
      orgId: scope.id,
      asOwner,
      asStaff: as(staff, { id: scope.id, role: 'branch_staff', branchId: soho }),
      soho,
      camden,
      mains: mains.body.id as string,
      breakfast: breakfast.body.id as string,
      size: size.body as { id: string; options: { id: string; name: string }[] },
      extras: extras.body as { id: string; options: { id: string; name: string }[] },
      pasta: pasta.body.id as string,
      salad: salad.body.id as string,
      eggs: eggs.body.id as string,
    };
  }

  const menuOf = (branchId: string) =>
    api().get(`/public/branches/${branchId}/menu`).set(HEADERS.internalToken, token);
  const validate = (body: object) =>
    api().post('/internal/carts/validate').set(HEADERS.internalToken, token).send(body);

  it('builds a catalog the editor and customers can read', async () => {
    const r = await restaurant();
    const catalog = await api().get('/catalog').set(r.asOwner).expect(200);
    expect(catalog.body).toMatchObject({ currency: 'GBP', imagesEnabled: true });
    expect(catalog.body.categories.map((c: { name: string }) => c.name)).toEqual([
      'Mains',
      'Breakfast',
    ]);
    expect(
      catalog.body.items.find((i: { id: string }) => i.id === r.pasta).modifierGroupIds,
    ).toEqual([r.size.id, r.extras.id]);

    const menu = await menuOf(r.soho).expect(200);
    expect(menu.body).toMatchObject({ branchName: 'Soho', openNow: true, currency: 'GBP' });
    const [mains, breakfast] = menu.body.categories;
    expect(mains.items.map((i: { name: string }) => i.name)).toEqual(['Cacio e pepe', 'Salad']);
    expect(mains.items[0]).toMatchObject({ priceMinor: 1200, availableNow: true });
    expect(breakfast).toMatchObject({ availableNow: false });
    expect(breakfast.items[0]).toMatchObject({ availableNow: false, unavailableReason: 'not_now' });

    const types = await outboxTypes();
    expect(types.filter((t) => t === 'menu.published').length).toBeGreaterThanOrEqual(7);
  });

  it('reflects an 86 at once, even with the menu cached, and rejects it in carts', async () => {
    const r = await restaurant();
    await menuOf(r.soho).expect(200);
    expect(ctx.menuCache.has(r.soho)).toBe(true);

    const off = await api()
      .put(`/branches/${r.soho}/items/${r.salad}/availability`)
      .set(r.asStaff)
      .send({ available: false })
      .expect(200);
    expect(off.body).toMatchObject({ itemId: r.salad, available: false, unavailableUntil: null });
    expect(ctx.menuCache.has(r.soho)).toBe(false);

    const menu = await menuOf(r.soho).expect(200);
    const salad = menu.body.categories[0].items[1];
    expect(salad).toMatchObject({
      name: 'Salad',
      availableNow: false,
      unavailableReason: 'sold_out',
    });
    // Camden still sells it.
    const camden = await menuOf(r.camden).expect(200);
    expect(camden.body.categories[0].items[1].availableNow).toBe(true);

    const cart = await validate({ branchId: r.soho, items: [{ itemId: r.salad, quantity: 1 }] });
    expect(cart.body.valid).toBe(false);
    expect(cart.body.problems).toEqual([
      expect.objectContaining({ line: 0, code: 'ITEM_SOLD_OUT' }),
    ]);
    expect(await outboxTypes()).toContain('item.availability_changed');

    await api()
      .put(`/branches/${r.soho}/items/${r.salad}/availability`)
      .set(r.asStaff)
      .send({ available: true })
      .expect(200);
    const back = await validate({ branchId: r.soho, items: [{ itemId: r.salad, quantity: 1 }] });
    expect(back.body.valid).toBe(true);
  });

  it('brings an item 86’d "for today" back at the branch’s midnight', async () => {
    const r = await restaurant();
    const off = await api()
      .put(`/branches/${r.soho}/items/${r.salad}/availability`)
      .set(r.asStaff)
      .send({ available: false, until: 'end_of_day' })
      .expect(200);
    expect(off.body.unavailableUntil).toBe('2026-12-22T00:00:00.000Z');

    ctx.clock.now = new Date('2026-12-22T09:00:00Z');
    const menu = await menuOf(r.soho).expect(200);
    expect(menu.body.categories[0].items[1].availableNow).toBe(true);
    const states = await api().get(`/branches/${r.soho}/menu-states`).set(r.asStaff).expect(200);
    expect(states.body).toEqual([expect.objectContaining({ itemId: r.salad, available: true })]);
  });

  it('prices carts with options and lists every problem', async () => {
    const r = await restaurant();
    const [regular, large] = r.size.options;
    const [parmesan, chilli, truffle] = r.extras.options;

    const ok = await validate({
      branchId: r.soho,
      items: [
        { itemId: r.pasta, quantity: 2, optionIds: [large!.id, parmesan!.id, chilli!.id] },
        { itemId: r.salad, quantity: 1 },
      ],
    }).expect(200);
    expect(ok.body).toMatchObject({
      valid: true,
      currency: 'GBP',
      subtotalMinor: (1200 + 300 + 100 + 50) * 2 + 800,
      prepTimeMinutes: 12,
    });
    expect(ok.body.lines[0]).toMatchObject({ unitPriceMinor: 1650, lineTotalMinor: 3300 });

    const bad = await validate({
      branchId: r.soho,
      items: [
        { itemId: r.pasta, quantity: 1, optionIds: [] },
        { itemId: r.pasta, quantity: 1, optionIds: [regular!.id, truffle!.id] },
        { itemId: r.pasta, quantity: 1, optionIds: [regular!.id, large!.id] },
        { itemId: r.eggs, quantity: 1 },
        { itemId: '00000000-0000-4000-8000-000000000999', quantity: 1 },
      ],
    }).expect(200);
    expect(bad.body.valid).toBe(false);
    expect(bad.body.problems.map((p: { line: number; code: string }) => [p.line, p.code])).toEqual([
      [0, 'OPTIONS_TOO_FEW'],
      [1, 'OPTION_UNAVAILABLE'],
      [2, 'OPTIONS_TOO_MANY'],
      [3, 'ITEM_NOT_NOW'],
      [4, 'ITEM_NOT_FOUND'],
    ]);

    // Breakfast is served Monday mornings.
    const morning = await validate({
      branchId: r.soho,
      at: '2026-12-21T09:30:00Z',
      items: [{ itemId: r.eggs, quantity: 1 }],
    });
    expect(morning.body.valid).toBe(true);

    const closed = await validate({
      branchId: r.soho,
      at: '2026-12-21T23:30:00Z',
      items: [{ itemId: r.salad, quantity: 1 }],
    });
    expect(closed.body.problems).toEqual([expect.objectContaining({ code: 'BRANCH_CLOSED' })]);
  });

  it('applies branch prices and hidden items, and drops the cache on branch edits', async () => {
    const r = await restaurant();
    await api()
      .put(`/branches/${r.camden}/items/${r.salad}/override`)
      .set(r.asOwner)
      .send({ priceMinor: 950 })
      .expect(200);
    await api()
      .put(`/branches/${r.camden}/items/${r.pasta}/override`)
      .set(r.asOwner)
      .send({ hidden: true })
      .expect(200);

    const camden = await menuOf(r.camden).expect(200);
    expect(camden.body.categories[0].items).toEqual([
      expect.objectContaining({ name: 'Salad', priceMinor: 950 }),
    ]);
    const hidden = await validate({
      branchId: r.camden,
      items: [{ itemId: r.pasta, quantity: 1 }],
    });
    expect(hidden.body.problems[0].code).toBe('ITEM_NOT_FOUND');
    expect(await outboxTypes()).toContain('item.price_changed');

    expect(ctx.menuCache.has(r.camden)).toBe(true);
    await api().patch(`/branches/${r.camden}`).set(r.asOwner).send({ active: false }).expect(200);
    expect(ctx.menuCache.has(r.camden)).toBe(false);
    const paused = await menuOf(r.camden).expect(200);
    expect(paused.body).toMatchObject({ acceptingOrders: false, openNow: false });
  });

  it('reorders, bulk-edits prices and protects non-empty categories', async () => {
    const r = await restaurant();
    await api()
      .put('/catalog/categories/order')
      .set(r.asOwner)
      .send({ ids: [r.breakfast, r.mains] })
      .expect(200);
    await api()
      .put(`/catalog/categories/${r.mains}/items/order`)
      .set(r.asOwner)
      .send({ ids: [r.salad, r.pasta] })
      .expect(200);
    await api()
      .put('/catalog/categories/order')
      .set(r.asOwner)
      .send({ ids: [r.mains] })
      .expect(422);

    const prices = await api()
      .put('/catalog/prices')
      .set(r.asOwner)
      .send({
        prices: [
          { itemId: r.pasta, priceMinor: 1300 },
          { itemId: r.salad, priceMinor: 800 },
        ],
      })
      .expect(200);
    expect(prices.body).toHaveLength(2);

    const catalog = await api().get('/catalog').set(r.asOwner).expect(200);
    expect(catalog.body.categories.map((c: { id: string }) => c.id)).toEqual([
      r.breakfast,
      r.mains,
    ]);
    const mains = catalog.body.items.filter(
      (i: { categoryId: string }) => i.categoryId === r.mains,
    );
    expect(
      mains
        .sort((a: { position: number }, b: { position: number }) => a.position - b.position)
        .map((i: { id: string; priceMinor: number }) => [i.id, i.priceMinor]),
    ).toEqual([
      [r.salad, 800],
      [r.pasta, 1300],
    ]);
    // Only the pasta's price changed.
    expect((await outboxTypes()).filter((t) => t === 'item.price_changed')).toHaveLength(1);

    await api().delete(`/catalog/categories/${r.mains}`).set(r.asOwner).expect(409);
    await api().delete(`/catalog/items/${r.eggs}`).set(r.asOwner).expect(204);
    await api().delete(`/catalog/categories/${r.breakfast}`).set(r.asOwner).expect(204);
  });

  it('keeps edits to owners and branch state to the branch', async () => {
    const r = await restaurant();
    await api().get('/catalog').set(r.asStaff).expect(200);
    await api().post('/catalog/categories').set(r.asStaff).send({ name: 'Desserts' }).expect(403);
    await api()
      .put(`/branches/${r.soho}/items/${r.salad}/override`)
      .set(r.asStaff)
      .send({ hidden: true })
      .expect(403);
    await api()
      .put(`/branches/${r.camden}/items/${r.salad}/availability`)
      .set(r.asStaff)
      .send({ available: false })
      .expect(403);

    const other = await api().post('/organizations').set(as(outsider)).send({ name: 'Other' });
    const asOutsider = as(outsider, { id: other.body.id, role: 'org_owner' });
    await api()
      .put(`/branches/${r.soho}/items/${r.salad}/availability`)
      .set(asOutsider)
      .send({ available: false })
      .expect(404);
    await api()
      .patch(`/catalog/items/${r.salad}`)
      .set(asOutsider)
      .send({ name: 'Mine' })
      .expect(404);

    // Images must come from the organization's own upload folder.
    await api()
      .patch(`/catalog/items/${r.salad}`)
      .set(r.asOwner)
      .send({ imagePublicId: 'dishpatch/menu/someone-else/x' })
      .expect(422);
    const signature = await api().post('/catalog/images/signature').set(r.asOwner).expect(200);
    expect(signature.body.folder).toBe(`dishpatch/menu/${r.orgId}`);
    const withImage = await api()
      .patch(`/catalog/items/${r.salad}`)
      .set(r.asOwner)
      .send({ imagePublicId: `dishpatch/menu/${r.orgId}/salad` })
      .expect(200);
    expect(withImage.body.image.url).toContain(`/dishpatch/menu/${r.orgId}/salad`);
  });

  it('serves unknown branches as not found', async () => {
    await menuOf('00000000-0000-4000-8000-000000000999').expect(404);
    await menuOf('not-a-uuid').expect(404);
  });
});

describe.skipIf(!databaseUrl)('internal lookups for order-service (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = user('Nadia');

  beforeEach(() => resetDatabase(ctx.db));
  afterAll(() => ctx.db.$disconnect());

  it('describes a branch and geocodes addresses', async () => {
    const org = await api().post('/organizations').set(as(owner)).send({ name: 'Noodle Bar' });
    const branch = await api()
      .post('/branches')
      .set(as(owner, { id: org.body.id, role: 'org_owner' }))
      .send({
        name: 'Hackney',
        address: { line1: 'Mare Street 1', city: 'London', country: 'United Kingdom' },
        deliveryRadiusKm: 4,
        timezone: 'Europe/London',
      });
    const lookup = await api()
      .get(`/internal/branches/${branch.body.id}`)
      .set(HEADERS.internalToken, token)
      .expect(200);
    expect(lookup.body).toEqual({
      id: branch.body.id,
      organizationId: org.body.id,
      organizationName: 'Noodle Bar',
      name: 'Hackney',
      timezone: 'Europe/London',
      active: true,
      location: { lat: 51.5072, lng: -0.1276 },
      deliveryRadiusKm: 4,
      stripeAccountId: null,
      // For couriers: where to collect, and who to call.
      address: expect.objectContaining({ line1: 'Mare Street 1', city: 'London', line2: null }),
      phone: null,
    });

    const found = await api()
      .post('/internal/geocoding/geocode')
      .set(HEADERS.internalToken, token)
      .send({ line1: '1 Main St', city: 'London', country: 'United Kingdom' })
      .expect(200);
    expect(found.body.location).toEqual({ lat: 51.5072, lng: -0.1276 });
    ctx.unknownAddresses.add('Nowhere 9');
    const missing = await api()
      .post('/internal/geocoding/geocode')
      .set(HEADERS.internalToken, token)
      .send({ line1: 'Nowhere 9', city: 'London', country: 'United Kingdom' })
      .expect(200);
    expect(missing.body.location).toBeNull();
  });
});

describe.skipIf(!databaseUrl)('restaurant discovery (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const search = (query: Record<string, string | number>) =>
    api()
      .get('/public/restaurants')
      .set(HEADERS.internalToken, token)
      .query(query)
      .expect(200)
      .then((res) => res.body.restaurants as Record<string, unknown>[]);

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.menuCache.clear();
    ctx.clock.now = MONDAY_NOON;
  });
  afterAll(() => ctx.db.$disconnect());

  async function restaurant(
    name: string,
    branches: {
      name: string;
      city: string;
      location?: { lat: number; lng: number };
      hours?: typeof everyDay;
    }[],
    dishes: string[],
    { listed = true } = {},
  ) {
    const owner = user(`${name} owner`);
    const org = await api().post('/organizations').set(as(owner)).send({ name });
    const asOwner = as(owner, { id: org.body.id as string, role: 'org_owner' });
    expect(org.body.listed).toBe(true);
    for (const branch of branches) {
      await api()
        .post('/branches')
        .set(asOwner)
        .send({
          name: branch.name,
          address: { line1: `${branch.name} Road 1`, city: branch.city, country: 'United Kingdom' },
          location: branch.location,
          deliveryRadiusKm: 3,
          timezone: 'Europe/London',
          serviceHours: branch.hours ?? everyDay,
        })
        .expect(201);
    }
    if (dishes.length) {
      const category = await api()
        .post('/catalog/categories')
        .set(asOwner)
        .send({ name: 'Mains' })
        .expect(201);
      for (const dish of dishes) {
        await api()
          .post('/catalog/items')
          .set(asOwner)
          .send({ categoryId: category.body.id, name: dish, priceMinor: 900, prepTimeMinutes: 10 })
          .expect(201);
      }
    }
    if (!listed) {
      const updated = await api()
        .patch('/organizations/current')
        .set(asOwner)
        .send({ listed: false })
        .expect(200);
      expect(updated.body.listed).toBe(false);
    }
  }

  it('lists opted-in restaurants with a menu, by name, place or dish, and near a point', async () => {
    await restaurant(
      'Luigi’s Pizzeria',
      [
        { name: 'Soho', city: 'London', location: { lat: 51.5136, lng: -0.1365 } },
        {
          name: 'Brixton',
          city: 'London',
          location: { lat: 51.4613, lng: -0.1156 },
          hours: [{ day: 2, opens: '17:00', closes: '22:00' }],
        },
      ],
      ['Margherita', 'Diavola', 'Calzone', 'Tiramisu'],
    );
    await restaurant(
      'Green Bowl',
      [{ name: 'Leeds Central', city: 'Leeds', location: { lat: 53.7997, lng: -1.5492 } }],
      ['Falafel bowl'],
    );
    await restaurant('Not Ready Yet', [{ name: 'Camden', city: 'London' }], []);
    await restaurant('Private Kitchen', [{ name: 'Hackney', city: 'London' }], ['Ramen'], {
      listed: false,
    });

    const all = await search({});
    expect(all.map((r) => `${r.restaurantName} ${r.branchName}`)).toEqual([
      'Green Bowl Leeds Central',
      // Once, by the branch that is open.
      'Luigi’s Pizzeria Soho',
    ]);
    expect(all.map((r) => r.branchCount)).toEqual([1, 2]);
    expect(all[1]).toMatchObject({
      acceptingOrders: true,
      openNow: true,
      distanceKm: null,
      deliversThere: null,
      dishes: ['Margherita', 'Diavola', 'Calzone'],
      address: { line1: 'Soho Road 1', city: 'London', postalCode: null },
    });
    expect(await search({ openNow: 'true' })).toHaveLength(2);

    const byDish = await search({ q: 'diavola' });
    expect(byDish.map((r) => r.branchName)).toEqual(['Soho']);
    // By a branch's name: that one, though the restaurant has more.
    expect(await search({ q: 'brixton' })).toMatchObject([
      { branchName: 'Brixton', branchCount: 2 },
    ]);
    expect(byDish[0]!.dishes).toEqual(['Diavola']);
    expect(await search({ q: 'leeds' })).toHaveLength(1);
    expect(await search({ q: 'luigi' })).toHaveLength(1);
    // Unlisted restaurants stay out, even when a dish matches.
    expect(await search({ q: 'ramen' })).toHaveLength(0);

    // Near Oxford Circus: Soho is about 0.6 km away and delivers; Brixton about 6 km and doesn't.
    const near = await search({ lat: 51.5154, lng: -0.1419 });
    expect(near.map((r) => r.branchName)).toEqual(['Soho', 'Leeds Central']);
    expect(near[0]).toMatchObject({ deliversThere: true });
    expect(near[0]!.distanceKm).toBeLessThan(1);
    expect(near[1]).toMatchObject({ deliversThere: false });
    // In Brixton, the same restaurant is shown by its other branch.
    expect((await search({ lat: 51.462, lng: -0.115 }))[0]).toMatchObject({
      branchName: 'Brixton',
      deliversThere: true,
    });

    // Each branch's page lists them all, as they are now.
    const menu = async (branchId: unknown) =>
      (
        await api()
          .get(`/public/branches/${String(branchId)}/menu`)
          .set(HEADERS.internalToken, token)
          .expect(200)
      ).body.branches as { branchId: string; name: string; openNow: boolean }[];
    const pages = await menu(near[0]!.branchId);
    expect(pages.map((b) => [b.name, b.openNow])).toEqual([
      ['Brixton', false],
      ['Soho', true],
    ]);
    expect(await menu(pages[0]!.branchId)).toEqual(pages);
    expect(await menu(near[1]!.branchId)).toHaveLength(1);
  });

  it('shows the restaurant’s own picture, set by its owner', async () => {
    const owner = user('Cover owner');
    const org = await api().post('/organizations').set(as(owner)).send({ name: 'Cover Cafe' });
    const orgId = org.body.id as string;
    expect(org.body.cover).toBeNull();
    const asOwner = as(owner, { id: orgId, role: 'org_owner' });
    const branch = await api()
      .post('/branches')
      .set(asOwner)
      .send({
        name: 'Soho',
        address: { line1: 'Soho Road 1', city: 'London', country: 'United Kingdom' },
        deliveryRadiusKm: 3,
        timezone: 'Europe/London',
        serviceHours: everyDay,
      })
      .expect(201);
    const category = await api()
      .post('/catalog/categories')
      .set(asOwner)
      .send({ name: 'Mains' })
      .expect(201);
    const dish = `dishpatch/menu/${orgId}/dish`;
    await api()
      .post('/catalog/items')
      .set(asOwner)
      .send({
        categoryId: category.body.id,
        name: 'Toast',
        priceMinor: 900,
        prepTimeMinutes: 10,
        imagePublicId: dish,
      })
      .expect(201);
    const menu = async () =>
      (await api().get(`/public/branches/${branch.body.id}/menu`).set(as(owner)).expect(200)).body;
    const save = (coverPublicId: string | null, headers = asOwner) =>
      api().patch('/organizations/current').set(headers).send({ coverPublicId });

    // Without one: a dish's photo on the card, none on the page.
    expect((await search({}))[0]).toMatchObject({ image: { publicId: dish } });
    expect((await menu()).coverUrl).toBeNull();

    const cover = `dishpatch/menu/${orgId}/front`;
    await save('dishpatch/menu/someone-else/front').expect(400);
    await save(cover, as(owner, { id: orgId, role: 'branch_manager' })).expect(403);
    expect((await save(cover).expect(200)).body.cover.publicId).toBe(cover);
    expect((await search({}))[0]).toMatchObject({ image: { publicId: cover } });
    // The cached menu is dropped.
    expect((await menu()).coverUrl).toContain(`w_1600,h_900,g_auto,f_auto,q_auto/${cover}`);
    // Other changes keep it.
    await api().patch('/organizations/current').set(asOwner).send({ phone: '123' }).expect(200);
    expect((await menu()).coverUrl).toContain(cover);

    expect((await save(null).expect(200)).body.cover).toBeNull();
    expect((await menu()).coverUrl).toBeNull();
  });

  it('checks the query', async () => {
    for (const query of [{ lat: 51.5 }, { limit: 500 }]) {
      await api()
        .get('/public/restaurants')
        .set(HEADERS.internalToken, token)
        .query(query)
        .expect(400);
    }
  });
});
