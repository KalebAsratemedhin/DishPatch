'use client';

import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { Button } from '@dishpatch/ui/components/button';
import { useActiveOrganization } from '@/hooks/use-organization';
import { ORG_ROLE_LABELS } from '@/lib/roles';

export function OrganizationSwitcher() {
  const { organizations, active, select } = useActiveOrganization();
  const router = useRouter();
  if (!active) return null;

  const subtitle = active.branchName
    ? `${ORG_ROLE_LABELS[active.role]} · ${active.branchName}`
    : ORG_ROLE_LABELS[active.role];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className="h-auto w-full max-w-64 justify-between gap-2 py-1.5 text-left"
          />
        }
      >
        <span className="grid min-w-0">
          <span className="truncate font-medium">{active.name}</span>
          <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <ChevronsUpDown className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Organizations</DropdownMenuLabel>
          {organizations.map((org) => (
            <DropdownMenuItem
              key={org.id}
              onClick={() => {
                select(org.id);
                router.push('/dashboard');
              }}
            >
              <span className="flex-1 truncate">{org.name}</span>
              {org.id === active.id && <Check />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/onboarding?new=1" />}>
          <Plus /> New organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
