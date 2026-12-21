import type { Metadata } from 'next';
import { CourierToday } from '@/components/courier/courier-today';

export const metadata: Metadata = { title: 'Courier' };

export default function CourierPage() {
  return <CourierToday />;
}
