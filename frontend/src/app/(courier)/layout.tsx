import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { CourierShell } from '@/components/courier/courier-shell';

/** Responsive pages for couriers and applicants (web pages, not a PWA). */
export default function CourierLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <CourierShell>{children}</CourierShell>
    </Suspense>
  );
}
