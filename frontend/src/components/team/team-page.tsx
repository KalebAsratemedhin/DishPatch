'use client';

import type { Branch, Member, OrgRole } from '@dishpatch/contracts';
import { Mail } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { Select, type SelectGroup } from '@dishpatch/ui/components/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dishpatch/ui/components/table';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useSession } from '@/hooks/use-session';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { ORG_ROLE_LABELS } from '@/lib/roles';
import {
  useListBranchesQuery,
  useListInvitationsQuery,
  useListMembersQuery,
  useRemoveMemberMutation,
  useRevokeInvitationMutation,
  useUpdateMemberMutation,
} from '@/store/api/organization-api';
import { InviteDialog } from './invite-dialog';

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** Role and branch as one choice: "Owner", or "<role> · <branch>", grouped by role. */
function assignmentOptions(branches: Branch[]): SelectGroup[] {
  return [
    {
      label: 'Whole organization',
      options: [{ value: 'org_owner:', label: 'Owner', description: 'Every branch' }],
    },
    ...(['branch_manager', 'branch_staff'] as OrgRole[]).map((role) => ({
      label: role === 'branch_manager' ? 'Managers' : 'Staff',
      options: branches.map((b) => ({
        value: `${role}:${b.id}`,
        label: `${ORG_ROLE_LABELS[role]} · ${b.name}`,
      })),
    })),
  ];
}

function MemberRow({
  member,
  branches,
  isOwner,
}: {
  member: Member;
  branches: Branch[];
  isOwner: boolean;
}) {
  const { user } = useSession();
  const router = useRouter();
  const [update, { isLoading: updating }] = useUpdateMemberMutation();
  const [remove, { isLoading: removing }] = useRemoveMemberMutation();
  const isMe = member.userId === user?.id;
  const branchName = branches.find((b) => b.id === member.branchId)?.name;

  async function onRemove() {
    const prompt = isMe
      ? 'Leave this organization? You’ll need a new invitation to come back.'
      : `Remove ${member.name} from the organization?`;
    if (!window.confirm(prompt)) return;
    try {
      await remove(member.id).unwrap();
      if (isMe) router.replace('/dashboard');
      else toast.success(`${member.name} removed`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-sm font-semibold text-primary"
          >
            {initialsOf(member.name)}
          </span>
          <div className="grid min-w-0">
            <span className="flex items-center gap-2 font-medium">
              <span className="truncate">{member.name}</span>
              {isMe && <Badge size="sm">You</Badge>}
            </span>
            <span className="truncate text-muted-foreground">{member.email}</span>
          </div>
        </div>
      </TableCell>
      <TableCell>
        {isOwner && !isMe ? (
          <Select
            size="sm"
            className="w-56"
            aria-label={`Role of ${member.name}`}
            value={`${member.role}:${member.branchId ?? ''}`}
            disabled={updating}
            options={assignmentOptions(branches)}
            onValueChange={(value) => {
              const [role, branchId] = value.split(':') as [OrgRole, string];
              update({ id: member.id, body: { role, branchId: branchId || null } })
                .unwrap()
                .then(() => toast.success('Role updated'))
                .catch((error: unknown) => toast.error(errorMessage(error)));
            }}
          />
        ) : (
          <span>
            {ORG_ROLE_LABELS[member.role]}
            {branchName && <span className="text-muted-foreground"> · {branchName}</span>}
          </span>
        )}
      </TableCell>
      <TableCell className="text-right">
        {(isOwner || isMe) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={removing}
            onClick={onRemove}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            {isMe ? 'Leave' : 'Remove'}
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

function Team() {
  const { active } = useActiveOrganization();
  const orgId = active!.id;
  const isOwner = active!.role === 'org_owner';
  const members = useListMembersQuery(orgId);
  const invitations = useListInvitationsQuery(orgId);
  const branches = useListBranchesQuery(orgId);
  const [revoke] = useRevokeInvitationMutation();

  if (members.isLoading || branches.isLoading) return <FullPageSpinner />;
  const branchList = branches.data ?? [];
  const branchName = (id: string | null) => branchList.find((b) => b.id === id)?.name;

  return (
    <>
      <PageHeader
        title="Team"
        description={
          isOwner
            ? 'Owners see every branch. Managers and staff see only their own.'
            : `The people working at ${active!.branchName ?? 'your branch'}.`
        }
        actions={<InviteDialog branches={branchList} />}
      />
      <div className="grid gap-8">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data?.map((member) => (
              <MemberRow key={member.id} member={member} branches={branchList} isOwner={isOwner} />
            ))}
          </TableBody>
        </Table>

        {invitations.data && invitations.data.length > 0 && (
          <section>
            <h2 className="mb-1 text-lg font-semibold">Pending invitations</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Sent, but not accepted yet. Links work for 7 days.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invited</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="hidden sm:table-cell">Expires</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.data.map((invitation) => (
                  <TableRow key={invitation.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground">
                          <Mail className="size-4" />
                        </span>
                        <span className="truncate font-medium">{invitation.email}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {ORG_ROLE_LABELS[invitation.role]}
                      {invitation.branchId && (
                        <span className="text-muted-foreground">
                          {' '}
                          · {branchName(invitation.branchId)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {dateFormat.format(new Date(invitation.expiresAt))}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() =>
                          revoke(invitation.id)
                            .unwrap()
                            .then(() => toast.success('Invitation withdrawn'))
                            .catch((error: unknown) => toast.error(errorMessage(error)))
                        }
                      >
                        Withdraw
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
      </div>
    </>
  );
}

export function TeamPage() {
  return (
    <RoleGate allow={['org_owner', 'branch_manager']}>
      <Team />
    </RoleGate>
  );
}
