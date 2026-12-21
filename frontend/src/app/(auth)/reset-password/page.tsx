import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';

export const metadata: Metadata = { title: 'Choose a new password' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
