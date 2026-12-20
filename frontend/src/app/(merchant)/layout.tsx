import { AppShell, type NavItem } from '@/components/app-shell';

const nav: NavItem[] = [
  { label: 'Overview', href: '/dashboard' },
  { label: 'Orders', href: '/dashboard/orders', comingIn: 'Phase 3' },
  { label: 'Menu', href: '/dashboard/menu', comingIn: 'Phase 2' },
  { label: 'Branches', href: '/dashboard/branches', comingIn: 'Phase 1' },
  { label: 'Reports', href: '/dashboard/reports', comingIn: 'Phase 8' },
  { label: 'Billing', href: '/dashboard/billing', comingIn: 'Phase 7' },
];

export default function MerchantLayout({ children }: LayoutProps<'/'>) {
  return (
    <AppShell area="Merchant" nav={nav}>
      {children}
    </AppShell>
  );
}
