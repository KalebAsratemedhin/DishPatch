import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { OrganizationSettings } from '@/components/merchant/organization-settings';

export const metadata: Metadata = { title: 'Settings' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <OrganizationSettings />
    </Suspense>
  );
}
