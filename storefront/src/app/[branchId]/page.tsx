import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OrderingPage } from '@/components/ordering-page';

export const metadata: Metadata = { title: 'Order online' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A branch's ordering page: the link a restaurant gives its customers. */
export default async function BranchOrderPage({ params }: PageProps<'/[branchId]'>) {
  const { branchId } = await params;
  if (!UUID.test(branchId)) notFound();
  return <OrderingPage branchId={branchId} />;
}
