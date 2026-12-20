import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { Placeholder } from '@/components/placeholder';

export const metadata: Metadata = { title: 'Ops' };

export default function OpsPage() {
  return (
    <>
      <PageHeader title="Ops console" description="Couriers, dispatch and platform health." />
      <Placeholder title="Dispatch board" phase="Phase 5 (intelligent dispatch)" />
    </>
  );
}
