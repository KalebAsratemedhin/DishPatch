'use client';

import type { CustomerOrder } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { ChevronRight, Receipt, Star } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { customerStatus, isActive, itemsSummary, placedAt, statusTone } from '@/lib/orders';
import { useMyOrdersQuery } from '@/store';
import { Stars } from '@dishpatch/ui/components/stars';

/** The customer's orders, newest first, with live ones refreshed. */
export function Orders() {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  return (
    <ul className="grid gap-3">
      {cursors.map((cursor, i) => (
        <OrdersPage
          key={cursor ?? 'first'}
          cursor={cursor}
          first={i === 0}
          onMore={i === cursors.length - 1 ? (next) => setCursors((c) => [...c, next]) : undefined}
        />
      ))}
    </ul>
  );
}

function OrdersPage({
  cursor,
  first,
  onMore,
}: {
  cursor?: string;
  first: boolean;
  onMore?: (cursor: string) => void;
}) {
  const probe = useMyOrdersQuery({ cursor });
  // Keep live orders fresh while the page is open (only the first page has recent ones).
  const live = first && (probe.data?.orders ?? []).some(isActive);
  const page = useMyOrdersQuery(
    { cursor },
    { pollingInterval: live ? 20_000 : 0, refetchOnMountOrArgChange: true },
  );
  const orders = page.data?.orders ?? [];

  if (page.isLoading) {
    return (
      <>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </>
    );
  }
  if (page.isError) return <p className="text-destructive">{errorMessage(page.error)}</p>;
  if (first && orders.length === 0) {
    return (
      <li className="grid justify-items-center gap-2 rounded-[1.5rem] border border-dashed px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Receipt className="size-6" aria-hidden />
        </span>
        <p className="mt-2 font-heading text-xl font-semibold">No orders yet</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Orders you place while signed in show up here, so you can follow them and rate them.
        </p>
        <Link href="/discover" className={buttonVariants({ className: 'mt-4' })}>
          Find a restaurant
        </Link>
      </li>
    );
  }
  return (
    <>
      {orders.map((order) => (
        <li key={order.id}>
          <OrderRow order={order} />
        </li>
      ))}
      {onMore && page.data?.nextCursor && (
        <li className="pt-2 text-center">
          <Button variant="outline" onClick={() => onMore(page.data!.nextCursor!)}>
            Show older orders
          </Button>
        </li>
      )}
    </>
  );
}

function OrderRow({ order }: { order: CustomerOrder }) {
  const toRate = order.reviewable && !order.review;
  return (
    <Link
      href={`/account/orders/${order.id}${toRate ? '#review' : ''}`}
      className="group flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-[border-color,box-shadow] hover:border-input-hover hover:shadow-[0_12px_30px_-24px_rgb(43_27_20/0.5)] sm:flex-row sm:items-center sm:gap-5 sm:p-5"
    >
      <span
        aria-hidden
        className="hidden size-12 shrink-0 items-center justify-center rounded-2xl bg-espresso font-heading text-lg font-semibold text-cream sm:flex"
      >
        {(order.restaurantName ?? 'R')[0]}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{order.restaurantName ?? 'Restaurant'}</span>
          <Badge size="sm" variant={statusTone(order)}>
            {customerStatus(order)}
          </Badge>
        </p>
        <p className="truncate text-sm text-muted-foreground">{itemsSummary(order)}</p>
        <p className="text-xs text-muted-foreground">
          #{order.number}
          {order.branchName && ` · ${order.branchName}`} · {placedAt(order.createdAt)}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4 sm:justify-end">
        {order.review ? (
          <Stars value={order.review.rating} className="text-sm" />
        ) : toRate ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-saffron/15 px-2.5 py-1 text-sm font-medium text-espresso">
            <Star className="size-3.5 fill-saffron text-saffron" /> Rate your order
          </span>
        ) : null}
        <span className="font-medium tabular-nums">
          {formatMoney(order.totalMinor, order.currency)}
        </span>
        <ChevronRight
          className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </div>
    </Link>
  );
}
