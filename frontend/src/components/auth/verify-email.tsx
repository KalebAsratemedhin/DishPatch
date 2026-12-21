'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { userUpdated } from '@/store/auth-slice';
import { useVerifyEmailMutation } from '@/store/api/identity-api';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { AuthCard, authButtonClass } from './auth-card';

export function VerifyEmail() {
  const token = useSearchParams().get('token');
  const [verify, { isSuccess, isError, error }] = useVerifyEmailMutation();
  const user = useAppSelector((state) => state.auth.user);
  const dispatch = useAppDispatch();
  const sent = useRef(false);

  useEffect(() => {
    // Tokens are single-use: send once, even when effects run twice in development.
    if (!token || sent.current) return;
    sent.current = true;
    void verify({ token });
  }, [token, verify]);

  useEffect(() => {
    if (isSuccess && user) dispatch(userUpdated({ ...user, emailVerified: true }));
  }, [isSuccess, user, dispatch]);

  if (!token || isError) {
    return (
      <AuthCard
        title="We couldn’t verify your email"
        description={
          token
            ? errorMessage(error, 'This link is invalid or has expired.')
            : 'This link is incomplete.'
        }
      >
        <p className="text-sm text-muted-foreground">
          You can send a new link from your dashboard after signing in.
        </p>
      </AuthCard>
    );
  }
  if (!isSuccess) return <FullPageSpinner label="Verifying your email" />;
  return (
    <AuthCard title="Email verified" description="Thanks, your email address is confirmed.">
      <Link href="/dashboard" className={authButtonClass()}>
        Continue to Dishpatch
      </Link>
    </AuthCard>
  );
}
