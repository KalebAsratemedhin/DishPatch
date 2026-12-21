import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { VerifyEmail } from '@/components/auth/verify-email';

export const metadata: Metadata = { title: 'Verify your email' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <VerifyEmail />
    </Suspense>
  );
}
