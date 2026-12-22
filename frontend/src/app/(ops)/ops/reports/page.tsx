import type { Metadata } from 'next';
import { OpsReportsPage } from '@/components/ops/ops-reports-page';

export const metadata: Metadata = { title: 'Reports' };

export default function Page() {
  return <OpsReportsPage />;
}
