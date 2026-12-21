'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { sessionLoading, sessionUnavailable, signedIn, signedOut } from '@/store/auth-slice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { hasSessionHint, refreshSession } from '@/store/session';

const noopSubscribe = () => () => {};

/**
 * The signed-in user. The first component that asks restores the session from the refresh
 * cookie. With `onlyIfHinted` (public pages), it restores only when this browser signed in before,
 * so anonymous visitors never call the API.
 */
export function useSession({ onlyIfHinted = false }: { onlyIfHinted?: boolean } = {}) {
  const auth = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  // The hint lives in localStorage, which the server can't see: false while prerendering.
  const hinted = useSyncExternalStore(noopSubscribe, hasSessionHint, () => false) || !onlyIfHinted;

  const restore = useCallback(() => {
    dispatch(sessionLoading());
    void refreshSession().then((result) => {
      if (result.kind === 'signed-in') dispatch(signedIn(result.data));
      else if (result.kind === 'signed-out') dispatch(signedOut());
      else dispatch(sessionUnavailable());
    });
  }, [dispatch]);

  useEffect(() => {
    if (auth.status === 'idle' && hinted) restore();
  }, [auth.status, hinted, restore]);

  return { ...auth, retry: restore };
}
