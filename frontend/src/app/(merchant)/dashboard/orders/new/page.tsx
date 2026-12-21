import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PhoneOrder } from '@/components/orders/phone-order';

export const metadata: Metadata = { title: 'Phone order' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <PhoneOrder />
    </Suspense>
  );
}
