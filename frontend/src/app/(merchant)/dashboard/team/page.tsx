import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { TeamPage } from '@/components/team/team-page';

export const metadata: Metadata = { title: 'Team' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <TeamPage />
    </Suspense>
  );
}
