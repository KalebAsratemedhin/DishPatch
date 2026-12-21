import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createReviewsService } from '../src/modules/reviews/index.js';
import {
  anonymous,
  asCustomer,
  asMember,
  ORG,
  OTHER_ORG,
  PIZZA,
  resetDatabase,
  SALAD,
  setup,
  SOHO,
} from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe.skipIf(!databaseUrl)('reviews (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const cara = asCustomer('00000000-0000-4000-8000-0000000000c1', 'Cara Diner');
  const dan = asCustomer('00000000-0000-4000-8000-0000000000d1', 'Dan');

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.clock.now = null;
  });
  afterAll(() => ctx.db.$disconnect());

  async function order(as: Record<string, string>, collect = true) {
    const placed = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(as)
      .send({
        fulfillment: 'pickup',
        customer: { name: 'Cara', phone: '+44 20 0000 0000', email: 'cara@example.com' },
        items: [
          { itemId: PIZZA, quantity: 1 },
          { itemId: SALAD, quantity: 1 },
        ],
      })
      .expect(201);
    const id = placed.body.id as string;
    if (collect) {
      for (const to of ['accepted', 'ready_for_pickup', 'picked_up']) {
        await api().post(`/orders/${id}/transitions`).set(owner).send({ to }).expect(200);
      }
    }
    return id;
  }

  const review = (id: string, as: Record<string, string>, body: object) =>
    api().put(`/customer/orders/${id}/review`).set(as).send(body);

  it('reviews a received order, once, and shows the ratings publicly', async () => {
    const pending = await order(cara, false);
    await review(pending, cara, { rating: 5 }).expect(409);
    const before = await api().get(`/customer/orders/${pending}`).set(cara).expect(200);
    expect(before.body).toMatchObject({ review: null, reviewable: false });

    const first = await order(cara);
    await review(first, dan, { rating: 5 }).expect(404);
    await review(first, cara, { rating: 6 }).expect(400);
    await review(first, cara, {
      rating: 5,
      dishes: [{ itemId: '30000000-0000-4000-8000-0000000000ff', rating: 4 }],
    }).expect(400);

    const saved = await review(first, cara, {
      rating: 4,
      comment: '  Crisp base, quick pickup.  ',
      dishes: [
        { itemId: PIZZA, rating: 5 },
        { itemId: SALAD, rating: 3 },
      ],
    }).expect(200);
    expect(saved.body).toMatchObject({ rating: 4, comment: 'Crisp base, quick pickup.' });
    // Changing it replaces it.
    await review(first, cara, { rating: 5, dishes: [{ itemId: PIZZA, rating: 4 }] }).expect(200);
    const mine = await api().get(`/customer/orders/${first}`).set(cara).expect(200);
    expect(mine.body).toMatchObject({
      reviewable: true,
      review: { rating: 5, comment: null, dishes: [{ itemId: PIZZA, rating: 4 }] },
    });

    const second = await order(dan);
    await review(second, dan, {
      rating: 2,
      comment: 'Cold when I got it',
      dishes: [{ itemId: PIZZA, rating: 1 }],
    }).expect(200);

    const pub = await api().get(`/public/restaurants/${ORG}/reviews`).set(anonymous).expect(200);
    expect(pub.body.summary).toEqual({ average: 3.5, count: 2, distribution: [0, 1, 0, 0, 1] });
    expect(pub.body.dishes).toEqual({ [PIZZA]: { average: 2.5, count: 2 } });
    expect(pub.body.reviews.map((r: { author: string }) => r.author)).toEqual(['Dan', 'Cara D.']);
    expect(pub.body.reviews[0]).toMatchObject({
      rating: 2,
      comment: 'Cold when I got it',
      branchName: 'Soho',
      dishes: [{ name: expect.any(String), rating: 1 }],
    });

    const commented = await api()
      .get(`/public/restaurants/${ORG}/reviews?withComments=true&limit=1`)
      .set(anonymous)
      .expect(200);
    expect(commented.body.reviews).toHaveLength(1);
    expect(commented.body.nextCursor).toBeNull();

    const ratings = await api()
      .get(`/public/ratings?ids=${ORG},${OTHER_ORG}`)
      .set(anonymous)
      .expect(200);
    expect(ratings.body).toEqual({ ratings: { [ORG]: { average: 3.5, count: 2 } } });
    await api().get('/public/ratings?ids=nope').set(anonymous).expect(400);
  });

  it('closes the review window after 30 days', async () => {
    const id = await order(cara);
    ctx.clock.now = new Date(Date.now() + 31 * 86_400_000);
    await review(id, cara, { rating: 5 }).expect(409);
  });

  it('keeps orders and reviews of closed accounts, unlinked', async () => {
    const id = await order(cara);
    await review(id, cara, { rating: 5, comment: 'Lovely' }).expect(200);
    await createReviewsService({ db: ctx.db }).forgetCustomer(
      '00000000-0000-4000-8000-0000000000c1',
    );
    expect((await api().get('/customer/orders').set(cara)).body.orders).toEqual([]);
    const pub = await api().get(`/public/restaurants/${ORG}/reviews`).set(anonymous).expect(200);
    expect(pub.body.reviews[0]).toMatchObject({ author: 'Former customer', comment: 'Lovely' });
  });
});
