import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { MenuPage } from '@/components/menu/menu-page';

export const metadata: Metadata = { title: 'Menu' };

export default function Page() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <MenuPage />
    </Suspense>
  );
}
