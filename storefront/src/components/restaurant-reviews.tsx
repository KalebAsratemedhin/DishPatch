'use client';

import type { PublicReview, RestaurantReviews as Reviews } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { cn } from '@dishpatch/ui/lib/utils';
import { MessageSquareQuote } from 'lucide-react';
import { useState } from 'react';
import { useRestaurantReviewsQuery } from '@/store';
import { Stars } from '@dishpatch/ui/components/stars';

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

/** The restaurant's rating breakdown and what customers wrote. */
export function RestaurantReviews({
  restaurantId,
  first,
}: {
  restaurantId: string;
  /** The first page, already loaded by the page (it also carries the dish ratings). */
  first: Reviews | undefined;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  if (!first) return <Skeleton className="h-48 rounded-[1.5rem]" />;
  const { summary } = first;

  return (
    <section id="reviews" className="scroll-mt-32">
      <h2 className="mb-5 font-heading text-2xl font-semibold">Reviews</h2>
      {!summary ? (
        <div className="flex items-center gap-4 rounded-[1.5rem] border border-dashed p-6 text-muted-foreground">
          <MessageSquareQuote className="size-6 shrink-0" aria-hidden />
          <p>
            No reviews yet. Customers with an account can rate their order once they’ve received it.
          </p>
        </div>
      ) : (
        <div className="grid gap-8 md:grid-cols-[16rem_1fr]">
          <div className="grid content-start gap-4 rounded-[1.5rem] border bg-card p-5 md:sticky md:top-36">
            <div className="flex items-end gap-3">
              <span className="font-heading text-5xl leading-none font-semibold tabular-nums">
                {summary.average.toFixed(1)}
              </span>
              <span className="grid gap-1 pb-0.5">
                <Stars value={summary.average} className="text-base" />
                <span className="text-xs text-muted-foreground">
                  {summary.count} {summary.count === 1 ? 'rating' : 'ratings'}
                </span>
              </span>
            </div>
            <ul className="grid gap-1.5" aria-label="Ratings by stars">
              {[5, 4, 3, 2, 1].map((stars) => {
                const n = summary.distribution[stars - 1];
                return (
                  <li key={stars} className="flex items-center gap-2 text-xs">
                    <span className="w-3 text-muted-foreground tabular-nums">{stars}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-saffron"
                        style={{ width: `${(n / summary.count) * 100}%` }}
                      />
                    </span>
                    <span className="w-6 text-right text-muted-foreground tabular-nums">{n}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <ul className="grid content-start gap-3">
            {first.reviews.map((review) => (
              <li key={review.id}>
                <ReviewCard review={review} />
              </li>
            ))}
            {cursors.map((cursor, i) => (
              <MorePage
                key={cursor}
                restaurantId={restaurantId}
                cursor={cursor}
                onMore={
                  i === cursors.length - 1 ? (next) => setCursors((c) => [...c, next]) : undefined
                }
              />
            ))}
            {cursors.length === 0 && first.nextCursor && (
              <li>
                <Button variant="outline" onClick={() => setCursors([first.nextCursor!])}>
                  More reviews
                </Button>
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}

function MorePage({
  restaurantId,
  cursor,
  onMore,
}: {
  restaurantId: string;
  cursor: string;
  onMore?: (cursor: string) => void;
}) {
  const page = useRestaurantReviewsQuery({ restaurantId, cursor });
  if (!page.data) return <Skeleton className="h-28 rounded-2xl" />;
  return (
    <>
      {page.data.reviews.map((review) => (
        <li key={review.id}>
          <ReviewCard review={review} />
        </li>
      ))}
      {onMore && page.data.nextCursor && (
        <li>
          <Button variant="outline" onClick={() => onMore(page.data!.nextCursor!)}>
            More reviews
          </Button>
        </li>
      )}
    </>
  );
}

function ReviewCard({ review }: { review: PublicReview }) {
  const initial = review.author[0]?.toUpperCase() ?? '?';
  return (
    <article className="grid gap-3 rounded-2xl border bg-card p-5">
      <header className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex size-9 items-center justify-center rounded-full bg-primary/10 font-heading font-semibold text-primary"
        >
          {initial}
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-medium">{review.author}</span>
          <span className="truncate text-xs text-muted-foreground">
            {when(review.createdAt)}
            {review.branchName && ` · ${review.branchName}`}
          </span>
        </span>
        <Stars value={review.rating} className="text-sm" />
      </header>
      {review.comment && <p className="leading-relaxed whitespace-pre-line">{review.comment}</p>}
      {review.dishes.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {review.dishes.map((dish) => (
            <li
              key={dish.name}
              className={cn(
                'inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs',
                dish.rating >= 4 ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {dish.name} · {dish.rating}★
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
