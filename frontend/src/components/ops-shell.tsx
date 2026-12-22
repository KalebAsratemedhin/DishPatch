'use client';

import {
  BarChart3,
  Bike,
  CalendarClock,
  LayoutDashboard,
  MapPinned,
  Route,
  Store,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { AppShell, type NavItem } from '@/components/app-shell';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { RequirePlatformRole, RequireSession } from '@/components/auth/guards';
import { useSession } from '@/hooks/use-session';

const nav: NavItem[] = [
  { label: 'Overview', icon: LayoutDashboard, href: '/ops' },
  { label: 'Dispatch', icon: Route, href: '/ops/dispatch' },
  { label: 'Couriers', icon: Bike, href: '/ops/couriers' },
  { label: 'Shifts', icon: CalendarClock, href: '/ops/shifts' },
  { label: 'Zones', icon: MapPinned, href: '/ops/zones' },
  { label: 'Reports', icon: BarChart3, href: '/ops/reports' },
];
const adminNav: NavItem[] = [{ label: 'Restaurants', icon: Store, href: '/ops/restaurants' }];

function Shell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  return (
    <AppShell
      area="Ops console"
      nav={user?.platformRole === 'platform_admin' ? [...nav, ...adminNav] : nav}
      account={
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <AccountMenu />
          </div>
          <NotificationBell feed="ops" />
        </div>
      }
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
