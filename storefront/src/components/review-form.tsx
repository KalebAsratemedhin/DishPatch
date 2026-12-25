'use client';

import { customerReviewBody, type CustomerOrder } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { FormError } from '@dishpatch/ui/components/field';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate } from '@dishpatch/ui/lib/form';
import { Check, Pencil } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useReviewOrderMutation } from '@/store';
import { Stars, StarInput } from '@dishpatch/ui/components/stars';

/**
 * Rate the restaurant and each dish of a received order, or show (and change) the review. There is
 * one per restaurant, so a later order there shows the same one.
 */
export function ReviewPanel({ order }: { order: CustomerOrder }) {
  const [editing, setEditing] = useState(false);
  const review = order.review;

  if (review && !editing) {
    return (
      <section id="review" className="grid scroll-mt-24 gap-4 rounded-[1.5rem] border bg-card p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold">Your review</h2>
            <p className="text-sm text-muted-foreground">
              Shown on {order.restaurantName ?? 'the restaurant'}’s page with your first name.
            </p>
          </div>
          {order.reviewable && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          )}
        </div>
        <Stars value={review.rating} className="text-xl" />
        {review.comment && <p className="leading-relaxed whitespace-pre-line">{review.comment}</p>}
        {review.dishes.length > 0 && (
          <ul className="grid gap-1.5 border-t pt-4">
            {review.dishes.map((dish) => (
              <li key={dish.itemId} className="flex items-center justify-between gap-3 text-sm">
                <span>{dish.name}</span>
                <Stars value={dish.rating} />
              </li>
            ))}
          </ul>
        )}
        {order.courier && (order.courier.rating || order.reviewable) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
            <span>
              {order.courier.name}, your courier{' '}
              <span className="text-muted-foreground">(not published)</span>
            </span>
            {order.courier.rating ? (
              <Stars value={order.courier.rating} />
            ) : (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Rate {order.courier.name}
              </Button>
            )}
          </div>
        )}
      </section>
    );
  }
  if (!order.reviewable) return null;
  return <ReviewForm order={order} onDone={() => setEditing(false)} />;
}

function ReviewForm({ order, onDone }: { order: CustomerOrder; onDone: () => void }) {
  const [submit, submitting] = useReviewOrderMutation();
  // One row per dish, even when the order had it twice with different options.
  const dishes = [...new Map(order.items.map((item) => [item.itemId, item.name])).entries()];
  const [rating, setRating] = useState(order.review?.rating ?? 0);
  const [comment, setComment] = useState(order.review?.comment ?? '');
  const [dishRatings, setDishRatings] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.review?.dishes.map((d) => [d.itemId, d.rating]) ?? []),
  );
  const [courierRating, setCourierRating] = useState(order.courier?.rating ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [thanks, setThanks] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(customerReviewBody, {
      rating,
      comment,
      courierRating: courierRating || undefined,
      dishes: Object.entries(dishRatings).map(([itemId, value]) => ({ itemId, rating: value })),
    });
    setMissing(!rating);
    setError(result.errors ? (result.errors.rating ?? Object.values(result.errors)[0]!) : null);
    if (!result.data) return;
    try {
      await submit({ ...result.data, orderId: order.id }).unwrap();
      setThanks(true);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form
      id="review"
      onSubmit={onSubmit}
      noValidate
      className="grid scroll-mt-24 gap-6 rounded-[1.5rem] border-2 border-saffron/50 bg-card p-6"
    >
      <div>
        <h2 className="font-heading text-xl font-semibold">
          {order.review ? 'Change your review' : 'How was it?'}
        </h2>
        <p className="text-sm text-muted-foreground">
          {order.review
            ? 'You have one review per restaurant. Saving replaces what you said before.'
            : 'Your rating helps other people choose, and tells the kitchen what to keep doing.'}
        </p>
      </div>
      <FormError message={error} />
      <div className="grid gap-2">
        <span className="text-sm font-medium">{order.restaurantName ?? 'The restaurant'}</span>
        <StarInput
          label={`Rate ${order.restaurantName ?? 'the restaurant'}`}
          value={rating}
          onChange={(value) => {
            setRating(value);
            setMissing(false);
          }}
          size="lg"
          invalid={missing}
        />
      </div>
      {order.courier && (
        <div className="grid gap-2">
          <span className="text-sm font-medium">
            {order.courier.name}, who brought it{' '}
            <span className="font-normal text-muted-foreground">(optional, not published)</span>
          </span>
          <StarInput
            label={`Rate ${order.courier.name}, your courier`}
            value={courierRating}
            onChange={setCourierRating}
          />
        </div>
      )}
      {dishes.length > 0 && (
        <fieldset className="grid gap-1">
          <legend className="mb-2 text-sm font-medium">
            The dishes <span className="font-normal text-muted-foreground">(optional)</span>
          </legend>
          {dishes.map(([itemId, name]) => (
            <div
              key={itemId}
              className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0"
            >
              <span className="text-sm">{name}</span>
              <StarInput
                label={`Rate ${name}`}
                size="sm"
                value={dishRatings[itemId] ?? 0}
                onChange={(value) => setDishRatings((r) => ({ ...r, [itemId]: value }))}
              />
            </div>
          ))}
        </fieldset>
      )}
      <label className="grid gap-2">
        <span className="text-sm font-medium">
          Tell others about it <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <Textarea
          rows={4}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="What did you like? Was anything off?"
        />
        <span className="text-xs text-muted-foreground">
          Shown with your first name and initial. {1000 - comment.length} characters left.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={submitting.isLoading}>
          {submitting.isLoading ? 'Sending…' : order.review ? 'Save review' : 'Post review'}
        </Button>
        {order.review && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
        {thanks && (
          <span className="inline-flex items-center gap-1 text-sm text-success" role="status">
            <Check className="size-4" /> Thanks!
          </span>
        )}
      </div>
    </form>
  );
}
