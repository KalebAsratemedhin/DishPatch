import type { Metadata } from 'next';
import { CourierShifts } from '@/components/courier/courier-shifts';

export const metadata: Metadata = { title: 'Shifts' };

export default function ShiftsPage() {
  return <CourierShifts />;
}
