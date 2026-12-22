'use client';

import { useEffect, useRef, useState } from 'react';
import { useShareLocationMutation } from '@/store/api/logistics-api';

export type LocationState = 'off' | 'asking' | 'on' | 'denied' | 'unsupported';

/** How often a position is sent at most (the browser may report more often). */
const EVERY_MS = 15_000;
/** With a job, the restaurant and customer follow along on a map. */
const EVERY_MS_ON_JOB = 4000;

/**
 * While on shift, shares the courier's position with dispatch (browser Geolocation, while this
 * page is open; no background tracking). Dispatch offers jobs to couriers near the restaurant. With a job
 * it is sent more often, for the live map.
 */
export function useShareLocation(enabled: boolean, onJob: boolean): LocationState {
  const [share] = useShareLocationMutation();
  const [state, setState] = useState<LocationState>('off');
  const last = useRef(0);
  const every = useRef(EVERY_MS);
  useEffect(() => {
    every.current = onJob ? EVERY_MS_ON_JOB : EVERY_MS;
  }, [onJob]);

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reflects the browser's support once
      setState('unsupported');
      return;
    }
    setState('asking');
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setState('on');
        const now = Date.now();
        if (now - last.current < every.current) return;
        last.current = now;
        void share({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.min(pos.coords.accuracy, 100_000),
        });
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? 'denied' : 'asking'),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 30_000 },
    );
    // Standing still sends no updates: resend the last one so it doesn't go stale.
    const keepAlive = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          last.current = Date.now();
          void share({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => undefined,
        { maximumAge: 60_000 },
      );
    }, 60_000);
    return () => {
      navigator.geolocation.clearWatch(id);
      clearInterval(keepAlive);
      setState('off');
    };
  }, [enabled, share]);

  return enabled ? state : 'off';
}
