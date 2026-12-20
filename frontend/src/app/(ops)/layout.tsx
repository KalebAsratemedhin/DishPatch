import { AppShell, type NavItem } from '@/components/app-shell';

const nav: NavItem[] = [
  { label: 'Overview', href: '/ops' },
  { label: 'Dispatch', href: '/ops/dispatch', comingIn: 'Phase 5' },
  { label: 'Couriers', href: '/ops/couriers', comingIn: 'Phase 4' },
  { label: 'Shifts', href: '/ops/shifts', comingIn: 'Phase 4' },
  { label: 'Restaurants', href: '/ops/restaurants', comingIn: 'Phase 1' },
];

export default function OpsLayout({ children }: LayoutProps<'/'>) {
  return (
    <AppShell area="Ops console" nav={nav}>
      {children}
    </AppShell>
  );
}
