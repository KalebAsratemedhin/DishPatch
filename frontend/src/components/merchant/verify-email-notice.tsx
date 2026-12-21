'use client';

import { toast } from 'sonner';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dishpatch/ui/components/alert';
import { Button } from '@dishpatch/ui/components/button';
import { useSession } from '@/hooks/use-session';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useResendVerificationMutation } from '@/store/api/identity-api';

export function VerifyEmailNotice() {
  const { user } = useSession();
  const [resend, { isLoading, isSuccess }] = useResendVerificationMutation();
  if (!user || user.emailVerified) return null;

  return (
    <Alert className="mb-6">
      <AlertTitle>Confirm your email address</AlertTitle>
      <AlertDescription>
        We sent a link to {user.email}. Confirming it lets you recover your account.
      </AlertDescription>
      <AlertAction>
        <Button
          size="sm"
          variant="outline"
          disabled={isLoading || isSuccess}
          onClick={() =>
            resend()
              .unwrap()
              .then(() => toast.success('Sent. Check your inbox.'))
              .catch((e: unknown) => toast.error(errorMessage(e)))
          }
        >
          {isSuccess ? 'Sent' : 'Resend link'}
        </Button>
      </AlertAction>
    </Alert>
  );
}
