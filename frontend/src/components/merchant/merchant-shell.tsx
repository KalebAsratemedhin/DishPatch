'use client';

import type { OrgRole } from '@dishpatch/contracts';
import {
  BarChart3,
  ClipboardList,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  Settings,
  Store,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { AppShell, type NavItem } from '@/components/app-shell';
import { RequireSession } from '@/components/auth/guards';
import { FullPageMessage, FullPageSpinner } from '@/components/full-page-status';
import { Button } from '@/components/ui/button';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@/lib/api-error';
import { OrganizationSwitcher } from './organization-switcher';
import { VerifyEmailNotice } from './verify-email-notice';

const ALL: OrgRole[] = ['org_owner', 'branch_manager', 'branch_staff'];

const NAV: (NavItem & { roles: OrgRole[] })[] = [
  { label: 'Overview', icon: LayoutDashboard, href: '/dashboard', roles: ALL },
  {
    label: 'Orders',
    icon: ClipboardList,
    href: '/dashboard/orders',
    comingIn: 'Phase 3',
    roles: ALL,
  },
  {
    label: 'Menu',
    icon: UtensilsCrossed,
    href: '/dashboard/menu',
    comingIn: 'Phase 2',
    roles: ALL,
  },
  { label: 'Branches', icon: Store, href: '/dashboard/branches', roles: ALL },
  { label: 'Team', icon: Users, href: '/dashboard/team', roles: ['org_owner', 'branch_manager'] },
  {
    label: 'Reports',
    icon: BarChart3,
    href: '/dashboard/reports',
    comingIn: 'Phase 8',
    roles: ['org_owner', 'branch_manager'],
  },
  {
    label: 'Billing',
    icon: CreditCard,
    href: '/dashboard/billing',
    comingIn: 'Phase 7',
    roles: ['org_owner'],
  },
  { label: 'Settings', icon: Settings, href: '/dashboard/settings', roles: ['org_owner'] },
  { label: 'API keys', icon: KeyRound, href: '/dashboard/api-keys', roles: ['org_owner'] },
];

function WithOrganization({ children }: { children: ReactNode }) {
  const { organizations, active, isLoading, isError, error, refetch } = useActiveOrganization();
  const router = useRouter();
  const none = !isLoading && !isError && organizations.length === 0;

  useEffect(() => {
    if (none) router.replace('/onboarding');
  }, [none, router]);

  if (isError) {
    return (
      <FullPageMessage
        title="We couldn’t load your organizations"
        description={errorMessage(error)}
        action={<Button onClick={() => refetch()}>Try again</Button>}
      />
    );
  }
  if (!active) return <FullPageSpinner label="Loading your organization" />;

  const nav = NAV.filter((item) => item.roles.includes(active.role)).map((item) =>
    // Managers and staff work in one branch.
    item.href === '/dashboard/branches' && active.branchId
      ? { ...item, label: 'My branch', href: `/dashboard/branches/${active.branchId}` }
      : item,
  );

  return (
    <AppShell
      area="Merchant"
      nav={nav}
      context={<OrganizationSwitcher />}
      account={<AccountMenu />}
      banner={<VerifyEmailNotice />}
    >
      {/* Re-mount pages when switching organizations, so no state carries over. */}
      <div key={active.id}>{children}</div>
    </AppShell>
  );
}

/** Signed-in users with an organization; others go to sign in or onboarding. */
export function MerchantShell({ children }: { children: ReactNode }) {
  return (
    <RequireSession>
      <WithOrganization>{children}</WithOrganization>
    </RequireSession>
  );
}
