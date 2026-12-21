'use client';

import type { Branch } from '@dishpatch/contracts';
import { Store } from 'lucide-react';
import { Select } from '@dishpatch/ui/components/select';

/** Chooses the branch a view applies to; fixed for managers and staff (their own branch). */
export function BranchPicker({
  branches,
  value,
  onChange,
  locked,
}: {
  branches: Branch[];
  value: string | null;
  onChange: (id: string) => void;
  locked?: boolean;
}) {
  if (locked || branches.length === 1) {
    const branch = branches.find((b) => b.id === value);
    return (
      <span className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-3.5 text-sm font-medium">
        <Store className="size-4 text-muted-foreground" aria-hidden />
        {branch?.name ?? 'Your branch'}
      </span>
    );
  }
  return (
    <div className="relative w-full sm:w-64 [&_[data-slot=select-trigger]]:pl-10">
      <Select
        aria-label="Branch"
        value={value}
        onValueChange={onChange}
        options={branches.map((b) => ({
          value: b.id,
          label: b.name,
          description: `${b.address.line1}, ${b.address.city}`,
        }))}
      />
      <Store
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
