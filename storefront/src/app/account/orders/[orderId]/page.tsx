import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OrderStatusPage } from '@/components/order-status';
import { RequireCustomer } from '@/components/require-customer';

export const metadata: Metadata = { title: 'Your order' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrderPage({ params }: PageProps<'/account/orders/[orderId]'>) {
  const { orderId } = await params;
  if (!UUID.test(orderId)) notFound();
  return (
    <RequireCustomer>
      <OrderStatusPage orderId={orderId} />
    </RequireCustomer>
  );
}
