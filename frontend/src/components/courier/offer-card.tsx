'use client';

import type { CourierOffer } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { Check, Clock, MapPin, Package, Store, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useNow } from '@/components/orders/use-now';
import { useRespondToOfferMutation } from '@/store/api/logistics-api';
import { oneLine } from './directions';

/** A job offered to the courier: accept or decline before the countdown runs out. */
export function OfferCard({ offer }: { offer: CourierOffer }) {
  const now = useNow(250);
  const [respond, responding] = useRespondToOfferMutation();
  const left = Math.max(0, new Date(offer.expiresAt).getTime() - now);
  const seconds = Math.ceil(left / 1000);
  // The bar runs down from what was left when the offer appeared (the parent keys by offer id).
  const [total] = useState(() => Math.max(left, 1));

  // A buzz when a new offer arrives (phones that support it).
  useEffect(() => {
    navigator.vibrate?.([200, 100, 200]);
  }, [offer.id]);

  const answer = (accept: boolean) =>
    void respond({ offerId: offer.id, accept })
      .unwrap()
      .then(() => accept && toast.success('Job accepted. Head to the restaurant.'))
      .catch((e: unknown) => toast.error(errorMessage(e)));

  const readyIn = Math.round((new Date(offer.readyAt).getTime() - now) / 60_000);
  return (
    <section
      aria-live="assertive"
      className="relative overflow-hidden rounded-3xl bg-espresso p-5 text-cream shadow-lg ring-2 ring-saffron sm:p-6"
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-1.5 bg-saffron transition-[width] duration-200 ease-linear"
        style={{ width: `${(left / total) * 100}%` }}
      />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-saffron uppercase">New job</p>
          <h2 className="mt-1 font-heading text-2xl font-semibold">{offer.restaurantName}</h2>
        </div>
        <span
          className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-cream/10 font-heading text-xl font-semibold tabular-nums"
          aria-label={`${seconds} seconds left`}
        >
          {seconds}
          <span className="text-[0.6rem] font-normal text-cream/60">sec</span>
        </span>
      </div>

      <dl className="mt-4 grid gap-3 text-sm">
        <div className="flex gap-3">
          <Store className="mt-0.5 size-4 shrink-0 text-saffron" />
          <div>
            <dt className="sr-only">Pickup</dt>
            <dd>{oneLine(offer.pickup)}</dd>
            {offer.pickupEtaMinutes !== null && (
              <dd className="text-cream/60">About {offer.pickupEtaMinutes} min from you</dd>
            )}
          </div>
        </div>
        <div className="flex gap-3">
          <MapPin className="mt-0.5 size-4 shrink-0 text-saffron" />
          <div>
            <dt className="sr-only">Drop-off</dt>
            <dd>
              {offer.dropoffArea || 'Drop-off'} · {offer.tripKm} km trip
            </dd>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-cream/75">
          <span className="inline-flex items-center gap-1.5">
            <Package className="size-4" /> {offer.itemCount}{' '}
            {offer.itemCount === 1 ? 'item' : 'items'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-4" />
            {readyIn > 0 ? `Ready in ${readyIn} min` : 'Ready now'}
          </span>
        </div>
      </dl>

      <div className="mt-5 grid grid-cols-[1fr_2fr] gap-2">
        <Button
          size="lg"
          variant="outline"
          className="border-cream/25 bg-transparent text-cream hover:bg-cream/10 hover:text-cream"
          disabled={responding.isLoading}
          onClick={() => answer(false)}
        >
          <X /> Decline
        </Button>
        <Button
          size="lg"
          className="h-12 bg-saffron text-espresso hover:bg-saffron/90"
          disabled={responding.isLoading || left === 0}
          onClick={() => answer(true)}
        >
          <Check /> Accept
        </Button>
      </div>
    </section>
  );
}
