import type { Metadata } from 'next';
import { ZonesPage } from '@/components/ops/zones/zones-page';

export const metadata: Metadata = { title: 'Zones' };

export default function Page() {
  return <ZonesPage />;
}
