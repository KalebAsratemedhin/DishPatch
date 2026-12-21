'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { PageHeader } from '@/components/page-header';
import { useCreateBranchMutation } from '@/store/api/organization-api';
import { BranchForm } from './branch-form';
import { DEFAULT_HOURS } from './service-hours-editor';

export function NewBranch() {
  const [create] = useCreateBranchMutation();
  const router = useRouter();
  return (
    <RoleGate allow={['org_owner']}>
      <PageHeader
        title="Add a branch"
        description="Search for its address or click the map, then set its opening hours."
      />
      <div className="max-w-6xl">
        <BranchForm
          mode="create"
          submitLabel="Add branch"
          onSubmit={async (body) => {
            const branch = await create({ ...body, serviceHours: DEFAULT_HOURS }).unwrap();
            toast.success(`${branch.name} added`);
            router.push(`/dashboard/branches/${branch.id}?tab=hours`);
          }}
        />
      </div>
    </RoleGate>
  );
}
