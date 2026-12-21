'use client';

import type { Branch, OrderStatus } from '@dishpatch/contracts';
import {
  ArrowRight,
  Ban,
  Bike,
  Check,
  ChefHat,
  Clock,
  Inbox,
  MapPin,
  Navigation,
  PackageCheck,
  Plus,
  Store,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { branchStatusNow, type BranchStatus } from '@/components/branches/hours';
import { StatusPill } from '@/components/branches/status-pill';
import { EmptyState } from '@/components/empty-state';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { Card } from '@dishpatch/ui/components/card';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useSession } from '@/hooks/use-session';
import { ORG_ROLE_LABELS } from '@/lib/roles';
import { cn } from '@dishpatch/ui/lib/utils';
import { useGetCatalogQuery } from '@/store/api/catalog-api';
import { useGetBoardQuery } from '@/store/api/orders-api';
import { useListApiKeysQuery } from '@/store/api/identity-api';
import {
  useListBranchesQuery,
  useListInvitationsQuery,
  useListMembersQuery,
} from '@/store/api/organization-api';

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function Overview() {
  const { active } = useActiveOrganization();
  const { user } = useSession();
  const org = active!;
  const isOwner = org.role === 'org_owner';
  const canManageTeam = isOwner || org.role === 'branch_manager';

  const branches = useListBranchesQuery(org.id);
  const members = useListMembersQuery(org.id, { skip: !canManageTeam });
  const invitations = useListInvitationsQuery(org.id, { skip: !canManageTeam });
  const apiKeys = useListApiKeysQuery(org.id, { skip: !isOwner });
  const catalog = useGetCatalogQuery(org.id, { skip: !isOwner });

  const now = new Date();
  const firstName = user?.name.split(/\s+/)[0];
  const list = branches.data ?? [];
  const statuses = new Map(list.map((b) => [b.id, branchStatusNow(b, now)]));
  const activeCount = list.filter((b) => b.active).length;
  const openCount = [...statuses.values()].filter((s) => s.state === 'open').length;
  const reach = list.length ? Math.max(...list.map((b) => b.deliveryRadiusKm)) : 0;

  return (
    <div className="grid gap-8">
      {/* Greeting */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">
            {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            <span aria-hidden="true"> · </span>
            {ORG_ROLE_LABELS[org.role]}
            {org.branchName && ` at ${org.branchName}`}
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-balance sm:text-4xl">
            {greeting(now)}
            {firstName && `, ${firstName}`}
          </h1>
          <p className="mt-2 text-muted-foreground">
            Here’s how <span className="font-medium text-foreground">{org.name}</span> looks right
            now.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageTeam && (
            <Link
              href="/dashboard/team"
              className={buttonVariants({ variant: 'outline', size: 'lg' })}
            >
              <UserPlus /> Invite
            </Link>
          )}
          {isOwner && (
            <Link href="/dashboard/branches/new" className={buttonVariants({ size: 'lg' })}>
              <Plus /> Add a branch
            </Link>
          )}
        </div>
      </header>

      {/* Key figures */}
      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          icon={Store}
          label="Branches"
          loading={branches.isLoading}
          value={list.length}
          hint={
            list.length === 0
              ? 'None yet'
              : activeCount === list.length
                ? 'All taking orders'
                : `${list.length - activeCount} paused`
          }
          href="/dashboard/branches"
        />
        <StatTile
          icon={Clock}
          label="Open now"
          loading={branches.isLoading}
          value={openCount}
          hint={activeCount ? `of ${activeCount} active` : 'No active branches'}
          tone={openCount > 0 ? 'success' : undefined}
        />
        <StatTile
          icon={Navigation}
          label="Delivery reach"
          loading={branches.isLoading}
          value={reach ? `${reach} km` : '—'}
          hint={reach ? 'Widest delivery radius' : 'Set when you add a branch'}
        />
        {canManageTeam ? (
          <StatTile
            icon={Users}
            label="Team"
            loading={members.isLoading || invitations.isLoading}
            value={members.data?.length ?? 0}
            hint={
              invitations.data?.length
                ? `${invitations.data.length} invite${invitations.data.length === 1 ? '' : 's'} pending`
                : 'No pending invites'
            }
            href="/dashboard/team"
          />
        ) : (
          <StatTile
            icon={Users}
            label="Your role"
            value={ORG_ROLE_LABELS[org.role]}
            hint={org.branchName ?? org.name}
          />
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <BranchesPanel
          className="lg:col-span-2"
          loading={branches.isLoading}
          branches={list}
          statuses={statuses}
          isOwner={isOwner}
        />
        {isOwner ? (
          <SetupChecklist
            loading={
              branches.isLoading || members.isLoading || apiKeys.isLoading || catalog.isLoading
            }
            steps={[
              {
                label: 'Confirm your email',
                done: !!user?.emailVerified,
                detail: 'So you can always recover your account.',
              },
              {
                label: 'Add your first branch',
                done: list.length > 0,
                detail: 'An address, delivery radius and hours.',
                href: '/dashboard/branches/new',
              },
              {
                label: 'Set opening hours',
                done: list.length > 0 && list.every((b) => b.serviceHours.length > 0),
                detail: 'Orders only arrive while a branch is open.',
                href: list.some((b) => b.serviceHours.length === 0)
                  ? `/dashboard/branches/${list.find((b) => b.serviceHours.length === 0)!.id}`
                  : '/dashboard/branches',
              },
              {
                label: 'Build your menu',
                done: (catalog.data?.items.length ?? 0) > 0,
                detail: 'Categories, dishes, prices and choices.',
                href: '/dashboard/menu',
              },
              {
                label: 'Invite your team',
                done: (members.data?.length ?? 0) > 1 || (invitations.data?.length ?? 0) > 0,
                detail: 'Managers and staff for each branch.',
                href: '/dashboard/team',
              },
              {
                label: 'Create an API key',
                done: (apiKeys.data?.length ?? 0) > 0,
                detail: 'Connect your POS or storefront.',
                href: '/dashboard/api-keys',
              },
            ]}
          />
        ) : (
          <Shortcuts branchId={org.branchId} canManageTeam={canManageTeam} />
        )}
      </div>

      <OrderBoardPreview organizationId={org.id} branchId={org.branchId} />
    </div>
  );
}

/* ---------------------------------------------------------------- pieces */

function SectionCard({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn('gap-0 py-0', className)}>
      <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  href,
  loading,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint: string;
  href?: string;
  loading?: boolean;
  tone?: 'success';
}) {
  const body = (
    <Card
      className={cn(
        'h-full gap-3 px-5 py-5 transition-transform',
        href && 'group-hover:-translate-y-0.5',
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
      </div>
      {loading ? (
        <>
          <Skeleton className="h-9 w-20" />
          <Skeleton className="h-4 w-28" />
        </>
      ) : (
        <>
          <p className="font-heading text-3xl leading-none font-semibold tracking-tight tabular-nums">
            {value}
          </p>
          <p
            className={cn(
              'flex items-center gap-1.5 text-xs text-muted-foreground',
              tone === 'success' && 'text-success',
            )}
          >
            {hint}
          </p>
        </>
      )}
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className="group rounded-[1.25rem] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

function BranchesPanel({
  branches,
  statuses,
  loading,
  isOwner,
  className,
}: {
  branches: Branch[];
  statuses: Map<string, BranchStatus>;
  loading: boolean;
  isOwner: boolean;
  className?: string;
}) {
  return (
    <SectionCard
      className={className}
      title="Branches"
      description="Where orders are cooked, and whether they’re open."
      action={
        branches.length > 0 && (
          <Link
            href="/dashboard/branches"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            View all <ArrowRight className="size-3.5" />
          </Link>
        )
      }
    >
      {loading ? (
        <div className="grid gap-3 px-6 pb-6">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : branches.length === 0 ? (
        <EmptyState
          className="mx-6 mb-6"
          icon={Store}
          title="No branches yet"
          description="Branches are the kitchens orders come from: each has an address, a delivery radius and opening hours."
          action={
            isOwner && (
              <Link href="/dashboard/branches/new" className={buttonVariants()}>
                <Plus /> Add a branch
              </Link>
            )
          }
        />
      ) : (
        <ul className="divide-y border-t">
          {branches.slice(0, 6).map((branch) => (
            <li key={branch.id}>
              <Link
                href={`/dashboard/branches/${branch.id}`}
                className="flex items-center gap-4 px-6 py-3.5 transition-colors hover:bg-muted/50"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                  <MapPin className="size-4" />
                </span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{branch.name}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    {branch.address.line1}, {branch.address.city} · {branch.deliveryRadiusKm} km
                  </span>
                </span>
                <StatusPill status={statuses.get(branch.id)!} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

interface Step {
  label: string;
  detail: string;
  done: boolean;
  href?: string;
}

function SetupChecklist({ steps, loading }: { steps: Step[]; loading: boolean }) {
  const done = steps.filter((s) => s.done).length;
  const complete = done === steps.length;

  return (
    <SectionCard
      title={complete ? 'You’re all set' : 'Get set up'}
      description={
        complete ? 'Everything’s ready for orders.' : `${done} of ${steps.length} steps done`
      }
    >
      <div className="px-6 pb-2">
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-500',
              complete ? 'bg-success' : 'bg-primary',
            )}
            style={{ width: loading ? 0 : `${(done / steps.length) * 100}%` }}
          />
        </div>
      </div>
      {loading ? (
        <div className="grid gap-3 px-6 py-4">
          {steps.map((s) => (
            <Skeleton key={s.label} className="h-10 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <ol className="grid gap-1 px-3 pt-2 pb-4">
          {steps.map((step) => {
            const content = (
              <>
                <span
                  className={cn(
                    'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                    step.done
                      ? 'border-success bg-success text-white dark:text-background'
                      : 'border-input',
                  )}
                >
                  {step.done && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className="grid min-w-0 flex-1">
                  <span
                    className={cn(
                      'text-sm font-medium',
                      step.done && 'text-muted-foreground line-through decoration-1',
                    )}
                  >
                    {step.label}
                  </span>
                  {!step.done && (
                    <span className="text-xs text-muted-foreground">{step.detail}</span>
                  )}
                </span>
                {!step.done && step.href && (
                  <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                )}
              </>
            );
            const row = 'flex items-start gap-3 rounded-xl px-3 py-2.5';
            return (
              <li key={step.label}>
                {!step.done && step.href ? (
                  <Link href={step.href} className={cn(row, 'group hover:bg-muted/50')}>
                    {content}
                  </Link>
                ) : (
                  <div className={row}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </SectionCard>
  );
}

function Shortcuts({
  branchId,
  canManageTeam,
}: {
  branchId: string | null;
  canManageTeam: boolean;
}) {
  const links: { label: string; detail: string; href: string; icon: LucideIcon }[] = [
    branchId
      ? {
          label: 'My branch',
          detail: 'Hours, address and delivery radius',
          href: `/dashboard/branches/${branchId}`,
          icon: Store,
        }
      : {
          label: 'Branches',
          detail: 'Hours, addresses and delivery radius',
          href: '/dashboard/branches',
          icon: Store,
        },
    {
      label: '86 board',
      detail: 'Mark dishes sold out with one tap',
      href: '/dashboard/menu?tab=board',
      icon: Ban,
    },
    ...(canManageTeam
      ? [
          {
            label: 'Team',
            detail: 'Invite and manage your staff',
            href: '/dashboard/team',
            icon: Users,
          },
        ]
      : []),
  ];
  return (
    <SectionCard title="Shortcuts" description="Jump to what you use most.">
      <ul className="grid gap-1 px-3 pb-4">
        {links.map(({ label, detail, href, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted/50"
            >
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="size-4" />
              </span>
              <span className="grid flex-1">
                <span className="text-sm font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{detail}</span>
              </span>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

const BOARD_COLUMNS: { label: string; icon: LucideIcon; statuses: OrderStatus[] }[] = [
  { label: 'New', icon: Inbox, statuses: ['received'] },
  { label: 'In the kitchen', icon: ChefHat, statuses: ['accepted', 'preparing'] },
  { label: 'Ready for pickup', icon: PackageCheck, statuses: ['ready_for_pickup'] },
  { label: 'Out for delivery', icon: Bike, statuses: ['picked_up'] },
];

/** Live counts per board column; the board itself is one click away. */
function OrderBoardPreview({
  organizationId,
  branchId,
}: {
  organizationId: string;
  branchId: string | null;
}) {
  const board = useGetBoardQuery({ organizationId, branchId }, { pollingInterval: 30_000 });
  const orders = board.data ?? [];
  return (
    <SectionCard
      title="Live order board"
      description="Every order from every channel, from ticket to doorstep."
      action={
        <Link
          href="/dashboard/orders"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          Open the board <ArrowRight />
        </Link>
      }
    >
      <div className="grid gap-3 px-6 pb-6 sm:grid-cols-2 lg:grid-cols-4">
        {BOARD_COLUMNS.map(({ label, icon: Icon, statuses }) => {
          const count = orders.filter((o) => statuses.includes(o.status)).length;
          const urgent = statuses[0] === 'received' && count > 0;
          return (
            <Link
              key={label}
              href="/dashboard/orders"
              className={cn(
                'flex min-h-28 flex-col rounded-2xl border p-4 transition-colors hover:border-input-hover',
                urgent ? 'border-primary/50 bg-primary/8' : 'bg-muted/30',
              )}
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <Icon className="size-4 text-muted-foreground" />
                {label}
              </span>
              <span className="mt-auto pt-4 font-heading text-3xl font-semibold tabular-nums">
                {board.isLoading ? <Skeleton className="h-8 w-10" /> : count}
              </span>
            </Link>
          );
        })}
      </div>
    </SectionCard>
  );
}
