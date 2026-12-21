import { AccountShell } from '@/components/account-nav';
import { RequireCustomer } from '@/components/require-customer';

export default function AccountLayout({ children }: LayoutProps<'/account'>) {
  return (
    <RequireCustomer>
      <AccountShell>{children}</AccountShell>
    </RequireCustomer>
  );
}
