import type { Metadata } from 'next';
import { CouriersPage } from '@/components/ops/couriers/couriers-page';

export const metadata: Metadata = { title: 'Couriers' };

export default function Page() {
  return <CouriersPage />;
}
