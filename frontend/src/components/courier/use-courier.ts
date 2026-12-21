'use client';

import { errorCode } from '@dishpatch/ui/lib/api-error';
import { useEffect, useRef } from 'react';
import { useSession } from '@/hooks/use-session';
import { signedIn } from '@/store/auth-slice';
import { useMyCourierQuery } from '@/store/api/logistics-api';
import { useAppDispatch } from '@/store/hooks';
import { refreshSession } from '@/store/session';

/**
 * The signed-in user's courier record: `none` before they apply. Once ops activate them, the
 * session is refreshed so the new courier role (granted by identity-service) takes effect.
 */
export function useCourier() {
  const me = useMyCourierQuery(undefined, { refetchOnFocus: true });
  const { user } = useSession();
  const dispatch = useAppDispatch();
  const refreshed = useRef(false);
  const active = me.data?.status === 'active';
  const needsRole = active && user?.platformRole !== 'courier';

  useEffect(() => {
    if (!needsRole || refreshed.current) return;
    refreshed.current = true;
    // The role arrives through an event: try again shortly if it hasn't landed yet.
    const attempt = (left: number) =>
      void refreshSession().then((result) => {
        if (result.kind !== 'signed-in') return;
        dispatch(signedIn(result.data));
        if (result.data.user.platformRole !== 'courier' && left > 0) {
          setTimeout(() => attempt(left - 1), 3000);
        }
      });
    attempt(5);
  }, [needsRole, dispatch]);

  const none = me.isError && errorCode(me.error) === 'NOT_APPLIED';
  const staff = Boolean(user?.platformRole && user.platformRole !== 'courier');
  return { ...me, none, staff, courier: me.data };
}
