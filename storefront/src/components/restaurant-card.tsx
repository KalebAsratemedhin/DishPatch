'use client';

import type { PublicRestaurant, RatingSummary } from '@dishpatch/contracts';
import { cn } from '@dishpatch/ui/lib/utils';
import { Bike, ImageIcon, MapPin, ShoppingBag, Store } from 'lucide-react';
import Link from 'next/link';
import { useRatingsQuery } from '@/store';
import { RatingPill } from '@dishpatch/ui/components/stars';

/** Ratings for a list of restaurants, in one request. */
export function useRatings(restaurants: PublicRestaurant[]) {
  const ids = [...new Set(restaurants.map((r) => r.restaurantId))];
  return useRatingsQuery(ids, { skip: ids.length === 0 }).data?.ratings ?? {};
}

/** A restaurant in discovery: opens its best branch's ordering page, which lists the others. */
export function RestaurantCard({
  restaurant: r,
  rating,
}: {
  restaurant: PublicRestaurant;
  rating?: RatingSummary;
}) {
  const [label, tone] = !r.acceptingOrders
    ? ['Not taking orders', 'bg-warning/15 text-warning']
    : r.openNow
      ? ['Open now', 'bg-success/15 text-success']
      : ['Closed now', 'bg-muted text-muted-foreground'];
  const sameName = r.branchName.toLowerCase() === r.restaurantName.toLowerCase();

  return (
    <Link
      href={`/${r.branchId}`}
      className={cn(
        'group flex h-full flex-col overflow-hidden rounded-[1.5rem] border bg-card transition-[border-color,box-shadow] hover:border-input-hover hover:shadow-[0_18px_40px_-28px_rgb(43_27_20/0.45)] focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
        !(r.acceptingOrders && r.openNow) && 'opacity-80',
      )}
    >
      {r.image ? (
        <span className="block overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it */}
          <img
            src={r.image.url}
            alt=""
            className="aspect-[16/9] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </span>
      ) : (
        <span className="flex aspect-[16/9] w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,var(--color-cream),var(--color-muted))] font-heading text-5xl font-semibold text-espresso/15">
          {r.restaurantName[0]}
          <ImageIcon className="sr-only" />
        </span>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-heading text-lg leading-tight font-semibold">
              {r.restaurantName}
            </h3>
            <p className="truncate text-sm text-muted-foreground">
              {sameName ? '' : `${r.branchName} · `}
              {r.address.line1}, {r.address.city}
            </p>
          </div>
          <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-medium', tone)}>
            {label}
          </span>
        </div>
        <RatingPill rating={rating} />
        {r.dishes.length > 0 && <p className="line-clamp-1 text-sm">{r.dishes.join(' · ')}</p>}
        <p className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
          {r.branchCount > 1 && (
            <span className="inline-flex items-center gap-1">
              <Store className="size-3.5" /> {r.branchCount} branches
            </span>
          )}
          {r.distanceKm !== null && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {r.distanceKm < 1 ? `${Math.round(r.distanceKm * 1000)} m` : `${r.distanceKm} km`}
            </span>
          )}
          {r.deliversThere === false ? (
            <span className="inline-flex items-center gap-1">
              <ShoppingBag className="size-3.5" /> Pickup only for you
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Bike className="size-3.5" />
              {r.deliversThere ? 'Delivers to you' : `Delivers within ${r.deliveryRadiusKm} km`}
            </span>
          )}
        </p>
      </div>
    </Link>
  );
}
