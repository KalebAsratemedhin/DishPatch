'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@dishpatch/ui/components/field';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Button } from '@dishpatch/ui/components/button';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useSession } from '@/hooks/use-session';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { ORG_ROLE_LABELS } from '@/lib/roles';
import { useLogoutMutation } from '@/store/api/identity-api';
import {
  useAcceptInvitationMutation,
  useLookupInvitationQuery,
} from '@/store/api/organization-api';
import { AuthCard, authButtonClass } from './auth-card';

export function AcceptInvitation() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const session = useSession();
  const { select } = useActiveOrganization();
  const invitation = useLookupInvitationQuery(token);
  const [accept, { isLoading }] = useAcceptInvitationMutation();
  const [logout] = useLogoutMutation();
  const [formError, setFormError] = useState<string | null>(null);

  if (invitation.isLoading || session.status === 'idle' || session.status === 'loading') {
    return <FullPageSpinner label="Loading the invitation" />;
  }

  const preview = invitation.data;
  if (!preview || preview.expired) {
    return (
      <AuthCard
        title="This invitation is no longer valid"
        description="It may have expired, been used, or been withdrawn. Ask whoever invited you to send a new one."
      >
        <Link href="/" className={authButtonClass('outline')}>
          Go to Dishpatch
        </Link>
      </AuthCard>
    );
  }

  const here = `/invite/${token}`;
  const role = ORG_ROLE_LABELS[preview.role];
  const description = (
    <>
      You’ve been invited to join{' '}
      <strong className="text-foreground">{preview.organizationName}</strong> as{' '}
      {role.toLowerCase()}
      {preview.branchName && (
        <>
          {' '}
          at <strong className="text-foreground">{preview.branchName}</strong>
        </>
      )}
      .
    </>
  );

  if (session.status !== 'authenticated' || !session.user) {
    const query = `?next=${encodeURIComponent(here)}&email=${encodeURIComponent(preview.email)}`;
    return (
      <AuthCard title="Join your team" description={description}>
        <div className="grid gap-2">
          <p className="mb-2 text-sm text-muted-foreground">
            The invitation is for{' '}
            <span className="font-medium text-foreground">{preview.email}</span>.
          </p>
          <Link href={`/sign-up${query}`} className={authButtonClass()}>
            Create an account
          </Link>
          <Link href={`/sign-in${query}`} className={authButtonClass('outline')}>
            I already have an account
          </Link>
        </div>
      </AuthCard>
    );
  }

  if (session.user.email.toLowerCase() !== preview.email) {
    return (
      <AuthCard
        title="Wrong account"
        description={
          <>
            This invitation is for {preview.email}, but you’re signed in as {session.user.email}.
          </>
        }
      >
        <Button
          className="w-full"
          variant="outline"
          onClick={async () => {
            await logout();
            router.replace(`/sign-in?next=${encodeURIComponent(here)}`);
          }}
        >
          Sign in with another account
        </Button>
      </AuthCard>
    );
  }

  async function onAccept() {
    setFormError(null);
    try {
      const { organizationId } = await accept(token).unwrap();
      select(organizationId);
      router.replace('/dashboard');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <AuthCard title="Join your team" description={description}>
      <div className="grid gap-3">
        <FormError message={formError} />
        <Button size="lg" className="w-full" onClick={onAccept} disabled={isLoading}>
          {isLoading ? 'Joining…' : `Join ${preview.organizationName}`}
        </Button>
      </div>
    </AuthCard>
  );
}
