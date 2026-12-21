'use client';

import { cn } from '@dishpatch/ui/lib/utils';
import { MapPin, Receipt, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useSession } from '@/store';

const SECTIONS = [
  { href: '/account', label: 'Orders', icon: Receipt },
  { href: '/account/addresses', label: 'Addresses', icon: MapPin },
  { href: '/account/settings', label: 'Account settings', icon: Settings },
];

/** The account area: a greeting, its sections, and the section's page. */
export function AccountShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { customer } = useSession();
  const active = (href: string) =>
    href === '/account'
      ? pathname === '/account' || pathname.startsWith('/account/orders')
      : pathname.startsWith(href);

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b bg-card">
        <div className="mx-auto w-full max-w-5xl px-5 pt-8 sm:px-8">
          <p className="text-sm text-muted-foreground">Your account</p>
          <h1 className="font-heading text-3xl font-semibold">
            Hi, {customer!.name.split(' ')[0]}
          </h1>
          <nav className="mt-6 -mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]">
            {SECTIONS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={active(href) ? 'page' : undefined}
                className={cn(
                  'inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground hover:text-foreground',
                  active(href) && 'border-primary text-foreground',
                )}
              >
                <Icon className="size-4" /> {label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
      <div className="mx-auto w-full max-w-5xl flex-1 px-5 py-8 sm:px-8">{children}</div>
    </div>
  );
}
