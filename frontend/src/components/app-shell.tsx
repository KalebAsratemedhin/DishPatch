import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { NavLink } from './nav-link';

export interface NavItem {
  label: string;
  href: string;
  /** Not built yet: shown greyed out with the phase that adds it. */
  comingIn?: string;
}

interface AppShellProps {
  area: string;
  nav: NavItem[];
  children: ReactNode;
}

/** Sidebar layout shared by the merchant and ops areas. */
export function AppShell({ area, nav, children }: AppShellProps) {
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <aside className="border-b bg-muted/30 md:w-60 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-4 md:block">
          <Link href="/" className="text-lg font-semibold">
            Dishpatch
          </Link>
          <p className="text-sm text-muted-foreground">{area}</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col">
          {nav.map((item) =>
            item.comingIn ? (
              <span
                key={item.href}
                className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground/60"
              >
                {item.label}
                <Badge variant="outline">{item.comingIn}</Badge>
              </span>
            ) : (
              <NavLink key={item.href} href={item.href}>
                {item.label}
              </NavLink>
            ),
          )}
        </nav>
      </aside>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
