import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Discover } from '@/components/discover';

export const metadata: Metadata = {
  title: 'Discover restaurants',
  description: 'Search local restaurants by name, dish or area, and order for pickup or delivery.',
};

export default function DiscoverPage() {
  return (
    <Suspense fallback={<FullPageSpinner label="Loading restaurants" />}>
      <Discover />
    </Suspense>
  );
}
