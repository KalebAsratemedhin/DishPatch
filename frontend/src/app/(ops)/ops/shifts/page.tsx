import type { Metadata } from 'next';
import { ShiftsPage } from '@/components/ops/shifts/shifts-page';

export const metadata: Metadata = { title: 'Shifts' };

export default function Page() {
  return <ShiftsPage />;
}
