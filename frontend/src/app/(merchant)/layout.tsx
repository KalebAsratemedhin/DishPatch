import { Suspense } from 'react';
import { FullPageSpinner } from '@/components/full-page-status';
import { MerchantShell } from '@/components/merchant/merchant-shell';

export default function MerchantLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <MerchantShell>{children}</MerchantShell>
    </Suspense>
  );
}
