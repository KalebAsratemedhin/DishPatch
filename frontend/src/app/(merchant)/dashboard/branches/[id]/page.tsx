import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { BranchSettings } from '@/components/branches/branch-settings';

export const metadata: Metadata = { title: 'Branch' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <BranchSettings />
    </Suspense>
  );
}
