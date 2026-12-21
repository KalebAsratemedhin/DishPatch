import { Suspense } from 'react';
import { FullPageSpinner } from '@/components/full-page-status';
import { OpsShell } from '@/components/ops-shell';

export default function OpsLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <OpsShell>{children}</OpsShell>
    </Suspense>
  );
}
