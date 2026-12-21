import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { AcceptInvitation } from '@/components/auth/accept-invitation';

export const metadata: Metadata = { title: 'Join your team' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <AcceptInvitation />
    </Suspense>
  );
}
