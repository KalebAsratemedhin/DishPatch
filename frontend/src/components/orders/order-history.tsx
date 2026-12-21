'use client';

import type { Order, OrderPage } from '@dishpatch/contracts';
import { Bike, ClipboardList, Search, ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { DatePicker } from '@dishpatch/ui/components/date-picker';
import { Input } from '@dishpatch/ui/components/input';
import { Select } from '@dishpatch/ui/components/select';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dishpatch/ui/components/table';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { channelLabel, itemsSummary, statusLabel, STATUS_TONE } from '@/lib/orders';
import { useListOrdersQuery, type HistoryArgs } from '@/store/api/orders-api';
import { useListBranchesQuery } from '@/store/api/organization-api';
import { OrderDrawer } from './order-drawer';

const STATUS_FILTERS = [
  { value: 'any', label: 'Any status' },
  { value: 'active', label: 'In progress' },
  { value: 'delivered,picked_up', label: 'Completed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'failed', label: 'Failed' },
];
const CHANNEL_FILTERS = [
  { value: 'any', label: 'Any channel' },
  { value: 'web', label: 'Web' },
  { value: 'app', label: 'App' },
  { value: 'phone', label: 'Phone' },
  { value: 'partner', label: 'Partners' },
];

/** Local midnight of a "YYYY-MM-DD" date as an ISO instant (the end date is inclusive). */
const startOf = (date: string, plusDays = 0) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d! + plusDays).toISOString();
};

/** Past orders with filters and search; pages load as you go. */
export function OrderHistory() {
  const { active } = useActiveOrganization();
  const org = active!;
  const branches = useListBranchesQuery(org.id);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('any');
  const [channel, setChannel] = useState('any');
  const [branchId, setBranchId] = useState('any');
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [open, setOpen] = useState<string | null>(null);

  // Search after a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const filters: Omit<HistoryArgs, 'cursor'> = {
    organizationId: org.id,
    q: q || undefined,
    status: status === 'any' ? undefined : status,
    channel: channel === 'any' ? undefined : channel,
    branchId: org.branchId ?? (branchId === 'any' ? undefined : branchId),
    from: from ? startOf(from) : undefined,
    to: to ? startOf(to, 1) : undefined,
  };
  const filterKey = JSON.stringify(filters);
  const [pagesFor, setPagesFor] = useState(filterKey);
  if (pagesFor !== filterKey) {
    // New filters start again from the first page.
    setPagesFor(filterKey);
    setCursors([undefined]);
  }

  const branchName = new Map((branches.data ?? []).map((b) => [b.id, b.name]));
  const multiBranch = !org.branchId && (branches.data?.length ?? 0) > 1;

  return (
    <>
      <PageHeader
        title="Order history"
        description="Search by order number, customer name, phone, email or partner reference."
        actions={
          <Link href="/dashboard/orders" className={buttonVariants({ variant: 'outline' })}>
            Back to the board
          </Link>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="#1042, Ada, +44…"
            aria-label="Search orders"
            className="h-10 pl-10"
          />
        </div>
        <Select
          size="sm"
          className="w-40"
          aria-label="Status"
          value={status}
          onValueChange={setStatus}
          options={STATUS_FILTERS}
        />
        <Select
          size="sm"
          className="w-36"
          aria-label="Channel"
          value={channel}
          onValueChange={setChannel}
          options={CHANNEL_FILTERS}
        />
        {multiBranch && (
          <Select
            size="sm"
            className="w-40"
            aria-label="Branch"
            value={branchId}
            onValueChange={setBranchId}
            options={[
              { value: 'any', label: 'All branches' },
              ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        )}
        <div className="flex items-center gap-2">
          <DatePicker
            className="w-40"
            value={from}
            onChange={setFrom}
            max={to ?? undefined}
            placeholder="From"
            clearable
          />
          <span className="text-muted-foreground">–</span>
          <DatePicker
            className="w-40"
            value={to}
            onChange={setTo}
            min={from ?? undefined}
            placeholder="To"
            clearable
          />
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead className="hidden lg:table-cell">Items</TableHead>
            <TableHead>Channel</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cursors.map((cursor, i) => (
            <HistoryPage
              key={`${filterKey}:${cursor ?? 'first'}`}
              args={{ ...filters, cursor }}
              branchName={multiBranch ? branchName : undefined}
              onOpen={setOpen}
              onNext={
                i === cursors.length - 1 ? (next) => setCursors((c) => [...c, next]) : undefined
              }
            />
          ))}
        </TableBody>
      </Table>

      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </>
  );
}

function HistoryPage({
  args,
  branchName,
  onOpen,
  onNext,
}: {
  args: HistoryArgs;
  branchName?: Map<string, string>;
  onOpen: (id: string) => void;
  /** Only on the last page loaded: shows "Load more". */
  onNext?: (cursor: string) => void;
}) {
  const page = useListOrdersQuery(args);
  if (page.isLoading) {
    return (
      <TableRow>
        <TableCell colSpan={6}>
          <Skeleton className="h-8" />
        </TableCell>
      </TableRow>
    );
  }
  if (page.isError || !page.data) {
    return (
      <TableRow>
        <TableCell colSpan={6} className="text-destructive">
          {errorMessage(page.error)}
        </TableCell>
      </TableRow>
    );
  }
  const data: OrderPage = page.data;
  if (data.orders.length === 0 && !args.cursor) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={6}>
          <EmptyState
            className="border-0"
            icon={ClipboardList}
            title="No orders found"
            description="Try another search or fewer filters."
          />
        </TableCell>
      </TableRow>
    );
  }
  return (
    <>
      {data.orders.map((order) => (
        <Row key={order.id} order={order} branchName={branchName} onOpen={onOpen} />
      ))}
      {onNext && data.nextCursor && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={6} className="text-center">
            <Button variant="outline" size="sm" onClick={() => onNext(data.nextCursor!)}>
              Load more
            </Button>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function Row({
  order,
  branchName,
  onOpen,
}: {
  order: Order;
  branchName?: Map<string, string>;
  onOpen: (id: string) => void;
}) {
  return (
    <TableRow className="cursor-pointer" onClick={() => onOpen(order.id)}>
      <TableCell>
        <span className="flex items-center gap-2">
          {order.fulfillment === 'delivery' ? (
            <Bike className="size-4 text-muted-foreground" aria-label="Delivery" />
          ) : (
            <ShoppingBag className="size-4 text-muted-foreground" aria-label="Pickup" />
          )}
          <span className="font-semibold tabular-nums">#{order.number}</span>
        </span>
        <span className="block text-xs text-muted-foreground">
          {new Date(order.createdAt).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
          {branchName && ` · ${branchName.get(order.branchId) ?? ''}`}
        </span>
      </TableCell>
      <TableCell>
        <span className="font-medium">{order.customer.name}</span>
        {order.customer.phone && (
          <span className="block text-xs text-muted-foreground">{order.customer.phone}</span>
        )}
      </TableCell>
      <TableCell className="hidden max-w-xs truncate text-muted-foreground lg:table-cell">
        {itemsSummary(order)}
      </TableCell>
      <TableCell>{channelLabel(order.channel)}</TableCell>
      <TableCell>
        <Badge variant={STATUS_TONE[order.status]}>{statusLabel(order)}</Badge>
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        {formatMoney(order.totalMinor, order.currency)}
      </TableCell>
    </TableRow>
  );
}
