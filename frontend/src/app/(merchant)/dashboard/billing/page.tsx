import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { BillingPage } from '@/components/billing/billing-page';

export const metadata: Metadata = { title: 'Billing' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <BillingPage />
    </Suspense>
  );
}
