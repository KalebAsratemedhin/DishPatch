import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { NewBranch } from '@/components/branches/new-branch';

export const metadata: Metadata = { title: 'Add a branch' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <NewBranch />
    </Suspense>
  );
}
