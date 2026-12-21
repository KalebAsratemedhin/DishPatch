'use client';

import { ChevronRight, MapPin, Plus, Store } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { EmptyState } from '@/components/empty-state';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import { buttonVariants } from '@dishpatch/ui/components/button';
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
import { useListBranchesQuery } from '@/store/api/organization-api';
import { branchStatusNow, summarizeHours } from './hours';
import { StatusPill } from './status-pill';

export function BranchList() {
  const { active } = useActiveOrganization();
  const router = useRouter();
  const branches = useListBranchesQuery(active!.id);
  const isOwner = active!.role === 'org_owner';

  // Managers and staff have a single branch: go straight to it.
  useEffect(() => {
    if (active?.branchId) router.replace(`/dashboard/branches/${active.branchId}`);
  }, [active?.branchId, router]);

  if (active?.branchId || branches.isLoading) return <FullPageSpinner />;
  if (branches.isError)
    return (
      <FullPageMessage title="Couldn’t load branches" description={errorMessage(branches.error)} />
    );

  return (
    <>
      <PageHeader
        title="Branches"
        description="Each branch has its own address, delivery radius and opening hours."
        actions={
          isOwner && (
            <Link href="/dashboard/branches/new" className={buttonVariants()}>
              <Plus /> Add a branch
            </Link>
          )
        }
      />
      {branches.data?.length === 0 ? (
        <EmptyState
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Branch</TableHead>
              <TableHead className="hidden sm:table-cell">Delivery</TableHead>
              <TableHead className="hidden lg:table-cell">Hours</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {branches.data?.map((branch) => (
              <TableRow
                key={branch.id}
                className="group cursor-pointer"
                onClick={() => router.push(`/dashboard/branches/${branch.id}`)}
              >
                <TableCell>
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                      <MapPin className="size-4" />
                    </span>
                    <div className="grid min-w-0">
                      <Link
                        href={`/dashboard/branches/${branch.id}`}
                        className="truncate font-medium outline-none hover:underline focus-visible:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {branch.name}
                      </Link>
                      <span className="truncate text-muted-foreground">
                        {branch.address.line1}, {branch.address.city}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden tabular-nums sm:table-cell">
                  {branch.deliveryRadiusKm} km
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">
                  {summarizeHours(branch.serviceHours)}
                </TableCell>
                <TableCell>
                  <StatusPill status={branchStatusNow(branch)} />
                </TableCell>
                <TableCell className="text-right">
                  <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
