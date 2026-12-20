import Link from 'next/link';
import { SystemStatus } from '@/components/system-status';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const areas = [
  {
    href: '/dashboard',
    title: 'Merchant dashboard',
    description: 'Orders, menus, branches, reports and billing.',
  },
  { href: '/ops', title: 'Ops console', description: 'Dispatch, couriers, onboarding and shifts.' },
  {
    href: '/courier',
    title: 'Courier',
    description: 'Go online, accept deliveries, update status.',
  },
  { href: '/sign-in', title: 'Sign in', description: 'Accounts arrive in Phase 1.' },
];

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Dishpatch</h1>
      <p className="mt-2 text-muted-foreground">From kitchen to doorstep, handled.</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {areas.map((area) => (
          <Link key={area.href} href={area.href} className="rounded-xl outline-offset-4">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader>
                <CardTitle>{area.title}</CardTitle>
                <CardDescription>{area.description}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-8">
        <SystemStatus />
      </div>
    </main>
  );
}
