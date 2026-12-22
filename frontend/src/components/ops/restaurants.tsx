'use client';

import { PLANS } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { RequirePlatformRole } from '@/components/auth/guards';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dishpatch/ui/components/table';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useListAllOrganizationsQuery } from '@/store/api/organization-api';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function List() {
  const organizations = useListAllOrganizationsQuery();
  if (organizations.isLoading) return <FullPageSpinner />;
  if (organizations.isError) {
    return (
      <FullPageMessage
        title="Couldn’t load restaurants"
        description={errorMessage(organizations.error)}
      />
    );
  }
  return (
    <>
      <PageHeader title="Restaurants" description="Every organization on Dishpatch." />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Organization</TableHead>
            <TableHead>Plan</TableHead>
            <TableHead>Branches</TableHead>
            <TableHead>Members</TableHead>
            <TableHead className="hidden sm:table-cell">Joined</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {organizations.data?.map((org) => (
            <TableRow key={org.id}>
              <TableCell className="font-medium">{org.name}</TableCell>
              <TableCell>
                <span className="flex flex-wrap items-center gap-2">
                  {PLANS[org.plan].name}
                  {org.billingStatus !== 'active' && (
                    <Badge variant={org.billingStatus === 'unpaid' ? 'destructive' : 'warning'}>
                      {org.billingStatus === 'unpaid' ? 'Unpaid' : 'Past due'}
                    </Badge>
                  )}
                </span>
              </TableCell>
              <TableCell>{org.branchCount}</TableCell>
              <TableCell>{org.memberCount}</TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell">
                {dateFormat.format(new Date(org.createdAt))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

export function Restaurants() {
  return (
    <RequirePlatformRole roles={['platform_admin']}>
      <List />
    </RequirePlatformRole>
  );
}
