'use client';

import type { OrgRole, PlatformRole } from '@dishpatch/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useSession } from '@/hooks/use-session';
import { homePathFor } from '@/lib/roles';

/** Renders its children for signed-in users; sends everyone else to sign in (and back). */
export function RequireSession({ children }: { children: ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (session.status === 'anonymous') {
      router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
    }
  }, [session.status, router, pathname]);

  if (session.status === 'authenticated') return children;
  if (session.status === 'error') {
    return (
      <FullPageMessage
        title="Dishpatch is not responding"
        description="Our servers may be waking up, which can take up to a minute. Try again shortly."
        action={<Button onClick={session.retry}>Try again</Button>}
      />
    );
  }
  return <FullPageSpinner label="Checking your session" />;
}

/** Only for users with one of the platform roles (Dishpatch staff, couriers). */
export function RequirePlatformRole({
  roles,
  children,
}: {
  roles: PlatformRole[];
  children: ReactNode;
}) {
  const { user } = useSession();
  if (user?.platformRole && roles.includes(user.platformRole)) return children;
  return (
    <FullPageMessage
      title="This area isn’t for your account"
      description="It is only available to Dishpatch staff with access to it."
      action={
        <Link href={homePathFor(user)} className={buttonVariants()}>
          Go to your home page
        </Link>
      }
    />
  );
}

/** Shows children to the given organization roles only (pages inside the merchant area). */
export function RoleGate({ allow, children }: { allow: OrgRole[]; children: ReactNode }) {
  const { active } = useActiveOrganization();
  if (active && allow.includes(active.role)) return children;
  return (
    <FullPageMessage
      title="You don’t have access to this page"
      description="Ask an owner of your organization if you need it."
      action={
        <Link href="/dashboard" className={buttonVariants({ variant: 'outline' })}>
          Back to the overview
        </Link>
      }
    />
  );
}
