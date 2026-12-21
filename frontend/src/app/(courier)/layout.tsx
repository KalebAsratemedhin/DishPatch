import Link from 'next/link';
import { Suspense } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Logo } from '@/components/landing/logo';
import { CourierGate } from '@/components/ops-shell';

/** Mobile-first layout for couriers (responsive web pages, not a PWA). */
export default function CourierLayout({ children }: LayoutProps<'/'>) {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <CourierGate>
        <div className="mx-auto flex min-h-svh w-full max-w-md flex-col">
          <header className="dark sticky top-0 z-10 flex items-center justify-between gap-2 bg-sidebar px-4 py-2 text-sidebar-foreground">
            <Link href="/" aria-label="Dishpatch home">
              <Logo tone="theme" />
            </Link>
            <div className="w-48">
              <AccountMenu />
            </div>
          </header>
          <main className="flex-1 p-4">{children}</main>
        </div>
      </CourierGate>
    </Suspense>
  );
}
