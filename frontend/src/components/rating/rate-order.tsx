'use client';

import { linkReviewBody, type ReviewInvitation } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { FormError } from '@dishpatch/ui/components/field';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { StarInput, Stars } from '@dishpatch/ui/components/stars';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate } from '@dishpatch/ui/lib/form';
import { useState, type FormEvent } from 'react';
import { useReviewByLinkMutation, useReviewInvitationQuery } from '@/store/api/analytics-api';

/** Rating an order from the link in the customer's email. */
export function RateOrder({ token }: { token: string }) {
  const { data: order, isLoading, error, refetch } = useReviewInvitationQuery(token);
  const [editing, setEditing] = useState(false);

  if (isLoading) return <FullPageSpinner label="Finding your order" />;
  if (!order) {
    const unknown = error && 'status' in error && error.status === 404;
    return (
      <FullPageMessage
        title={unknown ? 'This link doesn’t work' : 'We couldn’t open this page'}
        description={
          unknown ? 'Check that you copied all of it from your email.' : errorMessage(error)
        }
        action={unknown ? undefined : <Button onClick={() => refetch()}>Try again</Button>}
      />
    );
  }

  const restaurant = order.restaurantName ?? 'The restaurant';
  if (order.review && !editing) {
    return (
      <div className="grid gap-4" role="status">
        <h1 className="text-3xl font-semibold text-balance">Thanks for your review</h1>
        <p className="text-muted-foreground">
          {restaurant} · order #{order.orderNumber}
        </p>
        <Stars value={order.review.rating} className="text-2xl" />
        {order.review.comment && (
          <p className="leading-relaxed whitespace-pre-line">{order.review.comment}</p>
        )}
        {order.reviewable && (
          <Button variant="outline" className="w-fit" onClick={() => setEditing(true)}>
            Change it
          </Button>
        )}
      </div>
    );
  }
  if (!order.reviewable) {
    return (
      <FullPageMessage
        title="This order can’t be rated"
        description="You can rate an order once you’ve received it, for 30 days."
      />
    );
  }
  return (
    <RateForm
      token={token}
      order={order}
      restaurant={restaurant}
      onDone={() => setEditing(false)}
    />
  );
}

function RateForm({
  token,
  order,
  restaurant,
  onDone,
}: {
  token: string;
  order: ReviewInvitation;
  restaurant: string;
  onDone: () => void;
}) {
  const [submit, submitting] = useReviewByLinkMutation();
  const [rating, setRating] = useState(order.review?.rating ?? 0);
  const [courierRating, setCourierRating] = useState(order.review?.courierRating ?? 0);
  const [comment, setComment] = useState(order.review?.comment ?? '');
  const [dishes, setDishes] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.review?.dishes.map((d) => [d.itemId, d.rating]) ?? []),
  );
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setMissing(!rating);
    if (!rating) return setError(`Choose how many stars to give ${restaurant}`);
    const result = validate(linkReviewBody, {
      rating,
      comment,
      courierRating: courierRating || null,
      dishes: Object.entries(dishes).map(([itemId, value]) => ({ itemId, rating: value })),
    });
    setError(result.errors ? Object.values(result.errors)[0]! : null);
    if (!result.data) return;
    try {
      await submit({ ...result.data, token }).unwrap();
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-7">
      <header className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          {restaurant} · order #{order.orderNumber}
        </p>
        <h1 className="text-3xl font-semibold text-balance">How was your order?</h1>
      </header>
      <FormError message={error} />
      <div className="grid gap-2">
        <span className="font-medium">{restaurant}</span>
        <StarInput
          label={`Rate ${restaurant}`}
          size="lg"
          value={rating}
          invalid={missing}
          onChange={(value) => {
            setRating(value);
            setMissing(false);
          }}
        />
      </div>
      {order.courierName && (
        <div className="grid gap-2">
          <span className="font-medium">
            {order.courierName}, who brought it{' '}
            <span className="font-normal text-muted-foreground">(optional, not published)</span>
          </span>
          <StarInput
            label={`Rate ${order.courierName}, your courier`}
            value={courierRating}
            onChange={setCourierRating}
          />
        </div>
      )}
      <fieldset>
        <legend className="mb-1 font-medium">
          The dishes <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>
        {order.dishes.map(({ itemId, name }) => (
          <div
            key={itemId}
            className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0"
          >
            <span className="text-sm">{name}</span>
            <StarInput
              label={`Rate ${name}`}
              size="sm"
              value={dishes[itemId] ?? 0}
              onChange={(value) => setDishes((d) => ({ ...d, [itemId]: value }))}
            />
          </div>
        ))}
      </fieldset>
      <label className="grid gap-2">
        <span className="font-medium">
          Anything to add? <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <Textarea
          rows={4}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="What did you like? Was anything off?"
        />
      </label>
      <p className="text-sm text-muted-foreground">
        Your review of the restaurant and its dishes is published as “{order.author}”.
      </p>
      <Button type="submit" size="lg" className="w-full sm:w-fit" disabled={submitting.isLoading}>
        {submitting.isLoading ? 'Sending…' : order.review ? 'Save review' : 'Send review'}
      </Button>
    </form>
  );
}
