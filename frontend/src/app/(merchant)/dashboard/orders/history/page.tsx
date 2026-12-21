import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { OrderHistory } from '@/components/orders/order-history';

export const metadata: Metadata = { title: 'Order history' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <OrderHistory />
    </Suspense>
  );
}
