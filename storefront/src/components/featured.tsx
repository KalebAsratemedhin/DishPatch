'use client';

import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useSearchRestaurantsQuery } from '@/store';
import { RestaurantCard, useRatings } from './restaurant-card';

/** A few listed places, open ones first. Hidden until there is something to show. */
export function Featured() {
  const results = useSearchRestaurantsQuery({ limit: 6 });
  const restaurants = results.data?.restaurants ?? [];
  const ratings = useRatings(restaurants);
  if (results.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-72 rounded-[1.5rem]" />
        ))}
      </div>
    );
  }
  if (restaurants.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-muted-foreground">
        Restaurants are joining Dishpatch. Check back soon.
      </p>
    );
  }
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {restaurants.map((r) => (
          <li key={r.restaurantId}>
            <RestaurantCard restaurant={r} rating={ratings[r.restaurantId]} />
          </li>
        ))}
      </ul>
      <Link
        href="/discover"
        className="mt-6 inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
      >
        See every restaurant <ArrowRight className="size-4" />
      </Link>
    </>
  );
}
