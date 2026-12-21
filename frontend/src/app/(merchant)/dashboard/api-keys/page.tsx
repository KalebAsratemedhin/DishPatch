import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@/components/full-page-status';
import { ApiKeysPage } from '@/components/merchant/api-keys';

export const metadata: Metadata = { title: 'API keys' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <ApiKeysPage />
    </Suspense>
  );
}
