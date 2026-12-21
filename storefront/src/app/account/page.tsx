import type { Metadata } from 'next';
import { Orders } from '@/components/account-orders';

export const metadata: Metadata = { title: 'Your orders' };

export default function AccountPage() {
  return <Orders />;
}
