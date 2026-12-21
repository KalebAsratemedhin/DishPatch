'use client';

import { HEADERS, type Order, type OrderStreamEvent } from '@dishpatch/contracts';
import { useEffect, useRef, useState } from 'react';
import { ordersApi, upsertOrder } from '@/store/api/orders-api';
import { signedIn, signedOut } from '@/store/auth-slice';
import { useAppDispatch, useAppStore } from '@/store/hooks';
import { API_BASE, refreshSession } from '@/store/session';

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

/**
 * Keeps the order caches live: listens to the order stream (Server-Sent Events, read with fetch
 * so it can send the access token), applies each change to the cached boards, and refetches the
 * board on every (re)connect so nothing missed while disconnected is lost.
 */
export function useOrderStream({
  organizationId,
  branchId,
  onOrder,
}: {
  organizationId: string;
  branchId: string | null;
  /** Called for every pushed change (e.g. to chime on new orders). */
  onOrder?: (order: Order) => void;
}): StreamStatus {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  // Tagged with the stream it belongs to: a new branch reads as "connecting" until its stream is up.
  const key = `${organizationId}:${branchId ?? ''}`;
  const [state, setState] = useState<{ key: string; status: StreamStatus }>({
    key,
    status: 'connecting',
  });
  const handler = useRef(onOrder);
  useEffect(() => {
    handler.current = onOrder;
  }, [onOrder]);

  useEffect(() => {
    const controller = new AbortController();
    let attempt = 0;
    const setStatus = (status: StreamStatus) => setState({ key, status });

    async function connect(): Promise<void> {
      const token = store.getState().auth.accessToken;
      const url = `${API_BASE}/order/orders/stream${branchId ? `?branchId=${branchId}` : ''}`;
      const response = await fetch(url, {
        headers: {
          accept: 'text/event-stream',
          [HEADERS.organizationId]: organizationId,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (response.status === 401) {
        const refreshed = await refreshSession();
        if (refreshed.kind === 'signed-in') dispatch(signedIn(refreshed.data));
        else if (refreshed.kind === 'signed-out') {
          dispatch(signedOut());
          return;
        }
        throw new Error('retry');
      }
      if (!response.ok || !response.body) throw new Error(`stream ${response.status}`);

      attempt = 0;
      setStatus('live');
      // Catch up on anything that changed while we weren't listening.
      dispatch(ordersApi.util.invalidateTags([{ type: 'Orders', id: 'BOARD' }]));

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += value;
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const message = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = /^event: order\ndata: (.*)$/m.exec(message)?.[1];
          if (!data) continue;
          const { order } = JSON.parse(data) as OrderStreamEvent;
          upsertOrder(dispatch, order);
          // An open detail view refetches its timeline.
          dispatch(ordersApi.util.invalidateTags([{ type: 'Orders', id: order.id }]));
          handler.current?.(order);
        }
      }
    }

    async function run() {
      while (!controller.signal.aborted) {
        try {
          await connect();
          return;
        } catch {
          if (controller.signal.aborted) return;
          setStatus('reconnecting');
          // 1 s, 2 s, 4 s… up to 30 s.
          const wait = Math.min(30_000, 1000 * 2 ** attempt);
          attempt += 1;
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
      }
    }

    void run();
    return () => controller.abort();
  }, [key, organizationId, branchId, dispatch, store]);

  return state.key === key ? state.status : 'connecting';
}
