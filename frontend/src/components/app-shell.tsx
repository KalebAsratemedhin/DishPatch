import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/landing/logo';
import { NavLink } from './nav-link';

export interface NavItem {
  label: string;
  href: string;
  icon?: LucideIcon;
  /** Not built yet: shown greyed out with the phase that adds it. */
  comingIn?: string;
}

interface AppShellProps {
  area: string;
  nav: NavItem[];
  /** Under the area name, e.g. an organization switcher. */
  context?: ReactNode;
  /** Bottom of the sidebar, e.g. the account menu. */
  account?: ReactNode;
  /** Above the page, e.g. notices. */
  banner?: ReactNode;
  children: ReactNode;
}

/**
 * Sidebar layout shared by the merchant and ops areas: an espresso sidebar like the onboarding
 * one, the page on cream. The sidebar is a `dark` scope, so the menus inside it render dark.
 */
export function AppShell({ area, nav, context, account, banner, children }: AppShellProps) {
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <aside className="dark relative flex flex-col overflow-hidden bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-svh md:w-68 md:shrink-0">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-28 size-64 rounded-full bg-primary/20 blur-[80px]"
        />
        <div className="relative flex items-center justify-between gap-3 px-5 pt-5 pb-4 md:block">
          <Link href="/" aria-label="Dishpatch home" className="inline-flex flex-col">
            <Logo tone="theme" />
            <span className="mt-0.5 pl-10 text-xs tracking-wide text-sidebar-foreground/55 uppercase">
              {area}
            </span>
          </Link>
          {context && <div className="md:mt-6">{context}</div>}
        </div>
        <nav className="relative flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-y-auto">
          {nav.map((item) => {
            const Icon = item.icon;
            return item.comingIn ? (
              <span
                key={item.href}
                title={`Coming in ${item.comingIn}`}
                className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm text-sidebar-foreground/35"
              >
                {Icon && <Icon className="size-4" />}
                <span className="flex-1">{item.label}</span>
                <span className="hidden text-[0.7rem] md:inline">{item.comingIn}</span>
              </span>
            ) : (
              <NavLink key={item.href} href={item.href}>
                {Icon && <Icon className="size-4" />}
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        {account && (
          <div className="relative hidden border-t border-sidebar-border p-3 md:block">
            {account}
          </div>
        )}
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-10">
        {account && <div className="mb-4 flex justify-end md:hidden">{account}</div>}
        <div className="mx-auto w-full max-w-6xl">
          {banner}
          {children}
        </div>
      </main>
    </div>
  );
}
