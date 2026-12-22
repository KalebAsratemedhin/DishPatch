import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { CustomerEmails } from '@/components/notifications/customer-emails';

export const metadata: Metadata = { title: 'Customer emails' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <CustomerEmails />
    </Suspense>
  );
}
