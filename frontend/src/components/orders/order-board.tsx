'use client';

import type { Order, OrderStatus } from '@dishpatch/contracts';
import {
  Bike,
  ChefHat,
  History,
  Inbox,
  PackageCheck,
  PhoneCall,
  Store,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { Select } from '@dishpatch/ui/components/select';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useOrderStream, type StreamStatus } from '@/hooks/use-order-stream';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { playChime } from '@/lib/orders';
import { cn } from '@dishpatch/ui/lib/utils';
import { useListBranchesQuery } from '@/store/api/organization-api';
import { useGetBoardQuery, type BoardArgs } from '@/store/api/orders-api';
import { OrderCard } from './order-card';
import { OrderDrawer } from './order-drawer';
import { useNow } from './use-now';

const COLUMNS: { title: string; icon: LucideIcon; statuses: OrderStatus[]; empty: string }[] = [
  { title: 'New', icon: Inbox, statuses: ['received'], empty: 'New orders appear here.' },
  {
    title: 'In the kitchen',
    icon: ChefHat,
    statuses: ['accepted', 'preparing'],
    empty: 'Accepted orders cook here.',
  },
  {
    title: 'Ready',
    icon: PackageCheck,
    statuses: ['ready_for_pickup'],
    empty: 'Waiting for a courier or the customer.',
  },
  {
    title: 'On the way',
    icon: Bike,
    statuses: ['picked_up'],
    empty: 'Deliveries out with a courier.',
  },
];

const SOUND_KEY = 'dishpatch.orderSound';
const ALL = 'all';

/** The live order board: every channel, one screen, updated as it happens. */
export function OrderBoard() {
  const { active } = useActiveOrganization();
  const org = active!;
  const branches = useListBranchesQuery(org.id);
  const [picked, setPicked] = useState<string>(ALL);
  const branchId = org.branchId ?? (picked === ALL ? null : picked);
  const board: BoardArgs = useMemo(
    () => ({ organizationId: org.id, branchId }),
    [org.id, branchId],
  );
  const orders = useGetBoardQuery(board);
  const now = useNow();
  const [open, setOpen] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const sound = useChime();

  const onOrder = useCallback(
    (order: Order) => {
      // Only brand-new orders chime (not every status change).
      if (order.status !== 'received' || Date.now() - new Date(order.createdAt).getTime() > 60_000)
        return;
      sound.play();
      toast(`New order #${order.number}`, { description: order.customer.name });
      setFresh((current) => new Set(current).add(order.id));
      setTimeout(
        () =>
          setFresh((current) => {
            const next = new Set(current);
            next.delete(order.id);
            return next;
          }),
        4000,
      );
    },
    [sound],
  );
  const status = useOrderStream({ organizationId: org.id, branchId, onOrder });

  const waiting = (orders.data ?? []).filter((o) => o.status === 'received').length;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = waiting ? `(${waiting}) ${base}` : base;
    return () => {
      document.title = document.title.replace(/^\(\d+\) /, '');
    };
  }, [waiting]);

  const branchName = new Map((branches.data ?? []).map((b) => [b.id, b.name]));
  const showBranch = !branchId && (branches.data?.length ?? 0) > 1;

  if (orders.isLoading) return <FullPageSpinner label="Loading orders" />;
  if (orders.isError && !orders.data) {
    return (
      <FullPageMessage
        title="We couldn’t load the orders"
        description={errorMessage(orders.error)}
        action={<Button onClick={() => orders.refetch()}>Try again</Button>}
      />
    );
  }

  const list = orders.data ?? [];
  return (
    <>
      <PageHeader
        title="Orders"
        description="Every channel on one board. Changes from other screens show up instantly."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LiveStatus status={status} />
            <Button
              variant="outline"
              size="icon"
              onClick={sound.toggle}
              aria-pressed={sound.on}
              aria-label={sound.on ? 'Mute new-order sound' : 'Play a sound for new orders'}
              title={sound.on ? 'Sound on for new orders' : 'Sound off'}
            >
              {sound.on ? <Volume2 /> : <VolumeX />}
            </Button>
            <Link
              href="/dashboard/orders/history"
              className={buttonVariants({ variant: 'outline' })}
            >
              <History /> History
            </Link>
            <Link href="/dashboard/orders/new" className={buttonVariants()}>
              <PhoneCall /> Phone order
            </Link>
          </div>
        }
      />

      {!org.branchId && (branches.data?.length ?? 0) > 1 && (
        <div className="relative mb-5 w-full sm:w-64 [&_[data-slot=select-trigger]]:pl-10">
          <Select
            aria-label="Branch"
            value={picked}
            onValueChange={setPicked}
            options={[
              { value: ALL, label: 'All branches' },
              ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
          <Store
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
        </div>
      )}

      {sound.blocked && (
        <button
          type="button"
          onClick={sound.unlock}
          className="mb-5 flex w-full items-center gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-left text-sm"
        >
          <Volume2 className="size-4 text-warning" />
          Your browser paused sound. Click here to hear new orders.
        </button>
      )}

      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => {
          const items = list
            .filter((o) => column.statuses.includes(o.status))
            .sort((a, b) =>
              column.statuses[0] === 'received'
                ? a.createdAt.localeCompare(b.createdAt)
                : (a.readyAt ?? a.createdAt).localeCompare(b.readyAt ?? b.createdAt),
            );
          return (
            <section
              key={column.title}
              className={cn(
                'flex min-h-48 min-w-0 flex-col gap-3 rounded-[1.25rem] bg-muted/45 p-3',
                column.statuses[0] === 'received' && items.length > 0 && 'bg-primary/8',
              )}
            >
              <h2 className="flex items-center gap-2 px-1 pt-1 text-sm font-semibold">
                <column.icon className="size-4 text-muted-foreground" />
                {column.title}
                <span className="ml-auto rounded-md bg-card px-1.5 text-xs text-muted-foreground tabular-nums">
                  {items.length}
                </span>
              </h2>
              {items.length === 0 ? (
                <p className="px-1 py-6 text-center text-sm text-muted-foreground">
                  {column.empty}
                </p>
              ) : (
                items.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    now={now}
                    board={board}
                    fresh={fresh.has(order.id)}
                    branchName={showBranch ? branchName.get(order.branchId) : undefined}
                    onOpen={() => setOpen(order.id)}
                  />
                ))
              )}
            </section>
          );
        })}
      </div>

      <OrderDrawer orderId={open} board={board} onClose={() => setOpen(null)} />
    </>
  );
}

function LiveStatus({ status }: { status: StreamStatus }) {
  const live = status === 'live';
  return (
    <span
      className={cn(
        'inline-flex h-10 items-center gap-2 rounded-xl border px-3 text-sm',
        live ? 'text-success' : 'text-muted-foreground',
      )}
      role="status"
    >
      <span className={cn('size-2 rounded-full', live ? 'bg-success' : 'bg-muted-foreground/50')} />
      {live ? 'Live' : status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
    </span>
  );
}

/**
 * The new-order chime. Browsers only let a page play sound after a click, so a remembered "on"
 * may need one click to unlock after a reload.
 */
function useChime() {
  const context = useRef<AudioContext | null>(null);
  const [on, setOn] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(SOUND_KEY) !== 'on') return;
    const ctx = new AudioContext();
    context.current = ctx;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a saved preference
    setOn(true);
    setBlocked(ctx.state === 'suspended');
  }, []);

  return useMemo(
    () => ({
      on,
      blocked,
      play() {
        const ctx = context.current;
        if (!on || !ctx) return;
        if (ctx.state === 'suspended') {
          setBlocked(true);
          return;
        }
        playChime(ctx);
      },
      unlock() {
        void context.current?.resume().then(() => setBlocked(false));
      },
      toggle() {
        if (on) {
          localStorage.setItem(SOUND_KEY, 'off');
          setOn(false);
          setBlocked(false);
          return;
        }
        context.current ??= new AudioContext();
        void context.current.resume().then(() => {
          playChime(context.current!);
          setBlocked(false);
        });
        localStorage.setItem(SOUND_KEY, 'on');
        setOn(true);
      },
    }),
    [on, blocked],
  );
}
