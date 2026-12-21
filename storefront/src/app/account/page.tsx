import type { Metadata } from 'next';
import { Account } from '@/components/account';
import { RequireCustomer } from '@/components/require-customer';

export const metadata: Metadata = { title: 'Your orders' };

export default function AccountPage() {
  return (
    <RequireCustomer>
      <Account />
    </RequireCustomer>
  );
}
