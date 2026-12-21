'use client';

import {
  AVAILABILITIES,
  COURIER_STATUSES,
  PIPELINE_STATUSES,
  type Availability,
  type CourierStatus,
  type CourierSummary,
} from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dishpatch/ui/components/tabs';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { FileClock, Kanban, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { AVAILABILITY_LABELS, STATUS_LABELS, STATUS_TONES, VEHICLE_LABELS } from '@/lib/workforce';
import { useListCouriersQuery, useOpsZonesQuery } from '@/store/api/logistics-api';

const since = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

/** Ops: applicants moving through onboarding, and the courier roster. */
export function CouriersPage() {
  return (
    <>
      <PageHeader
        title="Couriers"
        description="Applicants on their way to the road, and everyone already on it."
      />
      <Tabs defaultValue="pipeline">
        <TabsList>
          <TabsTrigger value="pipeline">
            <Kanban /> Pipeline
          </TabsTrigger>
          <TabsTrigger value="roster">
            <Users /> Roster
          </TabsTrigger>
        </TabsList>
        <TabsContent value="pipeline" className="mt-6">
          <Pipeline />
        </TabsContent>
        <TabsContent value="roster" className="mt-6">
          <Roster />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Pipeline() {
  const list = useListCouriersQuery(
    { status: PIPELINE_STATUSES.join(','), limit: 100 },
    { refetchOnFocus: true, pollingInterval: 60_000 },
  );
  if (list.isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-4">
        {PIPELINE_STATUSES.map((s) => (
          <Skeleton key={s} className="h-64 rounded-2xl" />
        ))}
      </div>
    );
  }
  if (list.isError) return <p className="text-destructive">{errorMessage(list.error)}</p>;
  const couriers = list.data?.couriers ?? [];
  if (couriers.length === 0) {
    return (
      <EmptyState
        icon={Kanban}
        title="No applicants right now"
        description="New applications from the courier sign-up page show up here."
      />
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {PIPELINE_STATUSES.map((status) => {
        const column = couriers
          .filter((c) => c.status === status)
          .sort((a, b) => a.appliedAt.localeCompare(b.appliedAt));
        return (
          <section key={status} className="grid content-start gap-2 rounded-2xl bg-muted/40 p-3">
            <h2 className="flex items-center justify-between px-1 text-sm font-semibold">
              {STATUS_LABELS[status]}
              <span className="rounded-md bg-background px-1.5 text-xs tabular-nums text-muted-foreground">
                {column.length}
              </span>
            </h2>
            {column.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-muted-foreground">Nobody here</p>
            ) : (
              column.map((c) => <PipelineCard key={c.id} courier={c} />)
            )}
          </section>
        );
      })}
    </div>
  );
}

function PipelineCard({ courier: c }: { courier: CourierSummary }) {
  const docsDone = c.documents.approved === c.documents.required;
  return (
    <Link
      href={`/ops/couriers/${c.id}`}
      className="grid gap-1.5 rounded-xl border bg-card p-3 transition-colors hover:border-input-hover"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate font-medium">{c.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{since(c.appliedAt)}</span>
      </span>
      <span className="text-xs text-muted-foreground">
        {c.zone.name} · {VEHICLE_LABELS[c.vehicle]}
      </span>
      <span className="flex flex-wrap gap-1">
        <Badge size="sm" variant={docsDone ? 'success' : 'neutral'}>
          Docs {c.documents.approved}/{c.documents.required}
        </Badge>
        {c.documents.pending > 0 && (
          <Badge size="sm" variant="warning">
            <FileClock /> {c.documents.pending} to review
          </Badge>
        )}
      </span>
    </Link>
  );
}

function Roster() {
  const router = useRouter();
  const zones = useOpsZonesQuery();
  const [status, setStatus] = useState<CourierStatus | 'all'>('active');
  const [zoneId, setZoneId] = useState<string>('all');
  const [availability, setAvailability] = useState<Availability | 'all'>('all');
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim());
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const filters = {
    status: status === 'all' ? undefined : status,
    zoneId: zoneId === 'all' ? undefined : zoneId,
    availability: availability === 'all' ? undefined : availability,
    q: query || undefined,
  };
  const key = JSON.stringify(filters);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setCursors([undefined]);
            }}
            placeholder="Name, email or phone"
            aria-label="Search couriers"
            className="pl-9"
          />
        </div>
        <Select
          size="sm"
          className="w-44"
          aria-label="Status"
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setCursors([undefined]);
          }}
          options={[
            { value: 'all' as const, label: 'Any status' },
            ...COURIER_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
          ]}
        />
        <Select
          size="sm"
          className="w-44"
          aria-label="Zone"
          value={zoneId}
          onValueChange={(v) => {
            setZoneId(v);
            setCursors([undefined]);
          }}
          options={[
            { value: 'all', label: 'Every zone' },
            ...(zones.data ?? []).map((z) => ({ value: z.id, label: z.name })),
          ]}
        />
        <Select
          size="sm"
          className="w-44"
          aria-label="Availability"
          value={availability}
          onValueChange={(v) => {
            setAvailability(v);
            setCursors([undefined]);
          }}
          options={[
            { value: 'all' as const, label: 'Any availability' },
            ...AVAILABILITIES.map((a) => ({ value: a, label: AVAILABILITY_LABELS[a] })),
          ]}
        />
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Courier</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Now</TableHead>
            <TableHead className="hidden md:table-cell">Zone</TableHead>
            <TableHead className="hidden lg:table-cell">Vehicle</TableHead>
            <TableHead className="hidden lg:table-cell">Phone</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cursors.map((cursor, i) => (
            <RosterPage
              key={`${key}:${cursor ?? 'first'}`}
              filters={filters}
              cursor={cursor}
              onOpen={(id) => router.push(`/ops/couriers/${id}`)}
              onMore={
                i === cursors.length - 1 ? (c) => setCursors((all) => [...all, c]) : undefined
              }
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RosterPage({
  filters,
  cursor,
  onOpen,
  onMore,
}: {
  filters: Record<string, string | undefined>;
  cursor?: string;
  onOpen: (id: string) => void;
  onMore?: (cursor: string) => void;
}) {
  const page = useListCouriersQuery({ ...filters, cursor, limit: 50 }, { refetchOnFocus: true });
  if (page.isLoading) {
    return (
      <TableRow>
        <TableCell colSpan={6}>
          <Skeleton className="h-8" />
        </TableCell>
      </TableRow>
    );
  }
  const couriers = page.data?.couriers ?? [];
  if (!cursor && couriers.length === 0) {
    return (
      <TableRow>
        <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
          {page.isError ? errorMessage(page.error) : 'No couriers match.'}
        </TableCell>
      </TableRow>
    );
  }
  return (
    <>
      {couriers.map((c) => (
        <TableRow
          key={c.id}
          className="cursor-pointer"
          onClick={() => onOpen(c.id)}
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && onOpen(c.id)}
        >
          <TableCell>
            <span className="grid">
              <span className="font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground">{c.email}</span>
            </span>
          </TableCell>
          <TableCell>
            <Badge size="sm" variant={STATUS_TONES[c.status]}>
              {STATUS_LABELS[c.status]}
            </Badge>
          </TableCell>
          <TableCell>
            <span className="inline-flex items-center gap-1.5 text-sm">
              <span
                aria-hidden
                className={cn('size-2 rounded-full', {
                  'bg-success': c.availability === 'available',
                  'bg-warning': c.availability === 'break',
                  'bg-primary': c.availability === 'on_delivery',
                  'bg-muted-foreground/40': c.availability === 'offline',
                })}
              />
              {AVAILABILITY_LABELS[c.availability]}
            </span>
          </TableCell>
          <TableCell className="hidden md:table-cell">{c.zone.name}</TableCell>
          <TableCell className="hidden lg:table-cell">{VEHICLE_LABELS[c.vehicle]}</TableCell>
          <TableCell className="hidden text-muted-foreground lg:table-cell">{c.phone}</TableCell>
        </TableRow>
      ))}
      {onMore && page.data?.nextCursor && (
        <TableRow>
          <TableCell colSpan={6} className="text-center">
            <Button variant="outline" size="sm" onClick={() => onMore(page.data!.nextCursor!)}>
              Show more
            </Button>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
