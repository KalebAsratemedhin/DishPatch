'use client';

import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSession } from '@/store';

/** Renders its children for a signed-in customer; sends guests to sign in and back. */
export function RequireCustomer({ children }: { children: ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (session.status !== 'guest') return;
    // Signing out (or closing the account) here goes home; otherwise, sign in and come back.
    router.replace(session.byUser ? '/' : `/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [session.status, session.byUser, pathname, router]);
  if (session.status !== 'signed-in') return <FullPageSpinner label="Checking your account" />;
  return <>{children}</>;
}
