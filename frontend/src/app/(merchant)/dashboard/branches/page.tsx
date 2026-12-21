import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { BranchList } from '@/components/branches/branch-list';

export const metadata: Metadata = { title: 'Branches' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <BranchList />
    </Suspense>
  );
}
