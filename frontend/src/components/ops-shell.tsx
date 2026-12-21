'use client';

import { Bike, CalendarClock, LayoutDashboard, Route, Store } from 'lucide-react';
import type { ReactNode } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { AppShell, type NavItem } from '@/components/app-shell';
import { RequirePlatformRole, RequireSession } from '@/components/auth/guards';
import { useSession } from '@/hooks/use-session';

const nav: NavItem[] = [
  { label: 'Overview', icon: LayoutDashboard, href: '/ops' },
  { label: 'Dispatch', icon: Route, href: '/ops/dispatch', comingIn: 'Phase 5' },
  { label: 'Couriers', icon: Bike, href: '/ops/couriers', comingIn: 'Phase 4' },
  { label: 'Shifts', icon: CalendarClock, href: '/ops/shifts', comingIn: 'Phase 4' },
];
const adminNav: NavItem[] = [{ label: 'Restaurants', icon: Store, href: '/ops/restaurants' }];

function Shell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  return (
    <AppShell
      area="Ops console"
      nav={user?.platformRole === 'platform_admin' ? [...nav, ...adminNav] : nav}
      account={<AccountMenu />}
    >
      {children}
    </AppShell>
  );
}

export function OpsShell({ children }: { children: ReactNode }) {
  return (
    <RequireSession>
      <RequirePlatformRole roles={['platform_admin', 'ops_dispatcher']}>
        <Shell>{children}</Shell>
      </RequirePlatformRole>
    </RequireSession>
  );
}

export function CourierGate({ children }: { children: ReactNode }) {
  return (
    <RequireSession>
      <RequirePlatformRole roles={['courier']}>{children}</RequirePlatformRole>
    </RequireSession>
  );
}
