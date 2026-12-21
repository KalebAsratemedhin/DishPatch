import type { Metadata } from 'next';
import { OpsOverview } from '@/components/ops/ops-overview';

export const metadata: Metadata = { title: 'Ops' };

export default function OpsPage() {
  return <OpsOverview />;
}
