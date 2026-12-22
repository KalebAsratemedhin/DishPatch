'use client';

import type {
  ApiErrorBody,
  CourierPosition,
  DeliveryStatus,
  DeliveryTracking,
} from '@dishpatch/contracts';
import { useEffect, useState } from 'react';
import { API_BASE } from '@/store/session';

export type TrackingState =
  | { status: 'loading'; view: null }
  /** `live` is false while reconnecting (the last known view stays up). */
  | { status: 'ready'; view: DeliveryTracking; live: boolean }
  /** An unknown or expired link. */
  | { status: 'gone'; view: null; message: string };

const FINISHED: DeliveryStatus[] = ['delivered', 'failed', 'cancelled'];
const LOADING: TrackingState = { status: 'loading', view: null };

/**
 * Follows a delivery through its tracking link: the current view, then Server-Sent Events as the
 * courier moves. Reconnects by itself, and stops once the delivery is over.
 */
export function useDeliveryTracking(token: string): TrackingState {
  const [state, setState] = useState<{ token: string; value: TrackingState }>({
    token,
    value: LOADING,
  });

  useEffect(() => {
    const base = `${API_BASE}/logistics/public/tracking/${encodeURIComponent(token)}`;
    let stopped = false;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const update = (fn: (current: TrackingState) => TrackingState) =>
      setState((s) => ({ token, value: fn(s.token === token ? s.value : LOADING) }));
    const show = (view: DeliveryTracking) => {
      update(() => ({ status: 'ready', view, live: true }));
      if (FINISHED.includes(view.status)) source?.close();
    };
    const retry = () => {
      update((s) => (s.status === 'ready' ? { ...s, live: false } : s));
      // 1 s, 2 s, 4 s… up to 30 s.
      timer = setTimeout(() => void connect(), Math.min(30_000, 1000 * 2 ** attempt));
      attempt += 1;
    };

    // A plain read first: unlike EventSource, it tells an expired link from a lost connection.
    async function connect() {
      try {
        const res = await fetch(base, { cache: 'no-store' });
        if (stopped) return;
        if (res.status === 404 || res.status === 410) {
          const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
          update(() => ({
            status: 'gone',
            view: null,
            message: body?.error.message ?? 'This tracking link doesn’t work any more',
          }));
          return;
        }
        if (!res.ok) return retry();
        const view = (await res.json()) as DeliveryTracking;
        if (stopped) return;
        show(view);
        if (FINISHED.includes(view.status)) return;
      } catch {
        if (!stopped) retry();
        return;
      }

      source = new EventSource(`${base}/stream`);
      source.addEventListener('tracking', (e) => {
        attempt = 0;
        show(JSON.parse(e.data) as DeliveryTracking);
      });
      source.addEventListener('position', (e) => {
        const position = JSON.parse(e.data) as CourierPosition;
        update((s) => (s.status === 'ready' ? { ...s, view: { ...s.view, position } } : s));
      });
      source.onerror = () => {
        source?.close();
        if (!stopped) retry();
      };
    }

    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      source?.close();
    };
  }, [token]);

  return state.token === token ? state.value : LOADING;
}
