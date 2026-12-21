'use client';

import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { cn } from '@dishpatch/ui/lib/utils';
import { ChevronDown, Compass, LogOut, MapPin, Receipt, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, useSignOutMutation } from '@/store';
import { Brand } from './brand';

/** The bar on every page: brand, discover, and the customer's account. */
export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-cream/10 bg-espresso/95 text-cream backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-5 sm:px-8">
        <Link href="/" aria-label="Dishpatch home" className="mr-2 rounded-lg">
          <Brand />
        </Link>
        <Link
          href="/discover"
          className={cn(
            'hidden h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-cream/75 hover:bg-cream/10 hover:text-cream sm:inline-flex',
            pathname.startsWith('/discover') && 'bg-cream/10 text-cream',
          )}
        >
          <Compass className="size-4" /> Discover
        </Link>
        <div className="ml-auto">
          <Account />
        </div>
      </div>
    </header>
  );
}

function Account() {
  const session = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [signOut] = useSignOutMutation();

  if (session.status === 'unknown') {
    return <span aria-hidden className="block h-9 w-32 rounded-lg bg-cream/5" />;
  }
  if (session.status === 'guest' || !session.customer) {
    const next =
      pathname === '/' || pathname.startsWith('/sign')
        ? ''
        : `?next=${encodeURIComponent(pathname)}`;
    return (
      <div className="flex items-center gap-1.5">
        <Link
          href={`/sign-in${next}`}
          className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-cream hover:bg-cream/10"
        >
          Sign in
        </Link>
        <Link
          href={`/sign-up${next}`}
          className={cn(buttonVariants({ size: 'sm' }), 'hidden sm:inline-flex')}
        >
          Create account
        </Link>
      </div>
    );
  }

  const { customer } = session;
  const initials = customer.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="h-10 gap-2 rounded-xl px-1.5 text-cream hover:bg-cream/10 hover:text-cream sm:pr-3"
          />
        }
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-[#e07a5c] text-xs font-semibold text-espresso">
          {initials}
        </span>
        <span className="hidden max-w-36 truncate text-sm sm:block">{customer.name}</span>
        <ChevronDown className="hidden size-4 opacity-70 sm:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block truncate font-medium text-foreground">{customer.name}</span>
            <span className="block truncate font-normal">{customer.email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push('/account')}>
          <Receipt /> Your orders
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push('/account/addresses')}>
          <MapPin /> Addresses
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push('/account/settings')}>
          <Settings /> Account settings
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push('/discover')} className="sm:hidden">
          <Compass /> Discover
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() =>
            void signOut()
              .unwrap()
              .finally(() => router.push('/'))
          }
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
