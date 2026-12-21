import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { OrderBoard } from '@/components/orders/order-board';

export const metadata: Metadata = { title: 'Orders' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <OrderBoard />
    </Suspense>
  );
}
