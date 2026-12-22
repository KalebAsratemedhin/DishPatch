'use client';

import { LocateFixed, LocateOff, Radar } from 'lucide-react';
import { useCourierWorkQuery } from '@/store/api/logistics-api';
import { ActiveJob } from './active-job';
import { OfferCard } from './offer-card';
import { useShareLocation, type LocationState } from './use-share-location';

/**
 * While on shift: shares location, and shows an incoming offer or the job in progress (checked
 * every few seconds).
 */
export function WorkPanel() {
  const work = useCourierWorkQuery(undefined, {
    pollingInterval: 4000,
    skipPollingIfUnfocused: false,
  });
  const onShift = Boolean(work.data && work.data.availability !== 'offline');
  const location = useShareLocation(onShift, Boolean(work.data?.job));
  if (!work.data || !onShift) return null;
  const { offer, job, availability } = work.data;
  return (
    <div className="grid gap-4">
      {job ? (
        <ActiveJob job={job} />
      ) : offer ? (
        <OfferCard key={offer.id} offer={offer} />
      ) : availability === 'available' ? (
        <Waiting location={location} />
      ) : null}
      <LocationNote state={location} onJob={Boolean(job)} />
    </div>
  );
}

function Waiting({ location }: { location: LocationState }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
      <Radar className="size-5 shrink-0 animate-pulse text-primary" />
      {location === 'on'
        ? 'Waiting for a job near you. Keep this page open.'
        : 'Waiting for a job. Share your location to get ones nearby.'}
    </div>
  );
}

function LocationNote({ state, onJob }: { state: LocationState; onJob: boolean }) {
  if (state === 'on') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LocateFixed className="size-3.5 shrink-0 text-success" />
        {onJob
          ? 'The restaurant and customer can follow you until you finish this job. Keep this page open.'
          : 'Sharing your location while you’re on shift'}
      </p>
    );
  }
  if (state === 'denied' || state === 'unsupported') {
    return (
      <p className="flex items-start gap-2 rounded-xl bg-warning/12 px-3 py-2 text-sm">
        <LocateOff className="mt-0.5 size-4 shrink-0 text-warning" />
        {state === 'denied'
          ? 'Location is blocked for this site. Allow it in your browser settings so jobs near you come to you first.'
          : 'This browser can’t share location, so you’ll only get jobs others don’t take.'}
      </p>
    );
  }
  return null;
}
