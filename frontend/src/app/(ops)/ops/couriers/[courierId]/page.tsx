import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CourierDetailPage } from '@/components/ops/couriers/courier-detail';

export const metadata: Metadata = { title: 'Courier' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ params }: { params: Promise<{ courierId: string }> }) {
  const { courierId } = await params;
  if (!UUID.test(courierId)) notFound();
  return <CourierDetailPage id={courierId} />;
}
