'use client';

import { cn } from '@dishpatch/ui/lib/utils';
import { CalendarClock, Home, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { RequireSession } from '@/components/auth/guards';
import { Logo } from '@/components/landing/logo';
import { useMyCourierQuery } from '@/store/api/logistics-api';

const TABS = [
  { href: '/courier', label: 'Today', icon: Home },
  { href: '/courier/shifts', label: 'Shifts', icon: CalendarClock },
  { href: '/courier/profile', label: 'Profile', icon: UserRound },
];

/** Frame for applicants and couriers: top nav on wider screens, a tab bar on phones (once active). */
export function CourierShell({ children }: { children: ReactNode }) {
  return (
    <RequireSession>
      <Frame>{children}</Frame>
    </RequireSession>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const me = useMyCourierQuery();
  const active = me.data?.status === 'active';
  const isCurrent = (href: string) =>
    href === '/courier' ? pathname === href : pathname.startsWith(href);
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="dark sticky top-0 z-20 bg-sidebar text-sidebar-foreground">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4 sm:px-6 lg:px-8">
          <Link href="/courier" aria-label="Courier home" className="shrink-0">
            <Logo tone="theme" />
          </Link>
          {active && (
            <nav className="hidden items-center gap-1 md:flex" aria-label="Courier">
              {TABS.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isCurrent(href) ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground',
                    isCurrent(href) && 'bg-sidebar-accent text-sidebar-foreground',
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <div className="ml-auto w-44 sm:w-56">
            <AccountMenu />
          </div>
        </div>
      </header>
      <main
        className={cn(
          'mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-8 lg:px-8',
          active && 'pb-24 md:pb-8',
        )}
      >
        {children}
      </main>
      {active && (
        <nav
          aria-label="Courier"
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
        >
          {TABS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isCurrent(href) ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center gap-0.5 py-2.5 text-xs font-medium text-muted-foreground',
                isCurrent(href) && 'text-primary',
              )}
            >
              <Icon className="size-5" />
              {label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
