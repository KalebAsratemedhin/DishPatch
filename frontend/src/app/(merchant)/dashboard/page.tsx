import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { Placeholder } from '@/components/placeholder';

export const metadata: Metadata = { title: 'Dashboard' };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Your restaurant's orders and deliveries at a glance."
      />
      <Placeholder title="Live order board" phase="Phase 3 (unified order management)" />
    </>
  );
}
