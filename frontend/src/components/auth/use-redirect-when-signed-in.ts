'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSearchParam } from '@/hooks/use-search-param';
import { useSession } from '@/hooks/use-session';
import { safeNext } from '@dishpatch/ui/lib/form';
import { homePathFor } from '@/lib/roles';

/** Where to go after signing in: ?next= if it is on this site, else the user's home. */
export function useAfterSignIn() {
  const router = useRouter();
  const next = safeNext(useSearchParam('next'));
  return {
    next,
    go: (user: Parameters<typeof homePathFor>[0], fallback?: string) =>
      router.replace(next ?? fallback ?? homePathFor(user)),
  };
}

/** Sign-in and sign-up pages skip ahead for someone who is already signed in. */
export function useRedirectWhenSignedIn() {
  const session = useSession();
  const { go } = useAfterSignIn();
  useEffect(() => {
    if (session.status === 'authenticated') go(session.user);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the session is known
  }, [session.status]);
  return session;
}
