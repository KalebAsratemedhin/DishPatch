'use client';

import { buttonVariants } from '@dishpatch/ui/components/button';
import Link from 'next/link';
import { useSession } from '@/store';

/** The account pitch, or a way back to their orders when already signed in. */
export function HomeAccount() {
  const session = useSession();
  if (session.status === 'signed-in') {
    return (
      <Link href="/account" className={buttonVariants({ size: 'lg' })}>
        See your orders
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Link href="/sign-up" className={buttonVariants({ size: 'lg' })}>
        Create an account
      </Link>
      <Link href="/sign-in" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
        Sign in
      </Link>
    </div>
  );
}
