import { connection } from 'next/server';
import Link from 'next/link';
import { Brand } from './brand';

/** Read when the page is served (not at build), so one image works anywhere. */
async function dashboardUrl() {
  await connection();
  return (process.env.DASHBOARD_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export async function SiteFooter() {
  const dashboard = await dashboardUrl();
  return (
    <footer className="border-t bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 text-sm text-muted-foreground sm:flex-row sm:items-center sm:px-8">
        <Brand className="text-foreground" />
        <nav className="flex flex-wrap gap-x-5 gap-y-2 sm:ml-auto">
          <Link href="/discover" className="hover:text-foreground">
            Discover
          </Link>
          <Link href="/account" className="hover:text-foreground">
            Your orders
          </Link>
          <a href={`${dashboard}/sign-up`} className="hover:text-foreground">
            Run a restaurant? Take orders with Dishpatch
          </a>
        </nav>
      </div>
    </footer>
  );
}
