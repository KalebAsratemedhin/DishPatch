'use client';

import type { OrderSettings } from '@dishpatch/contracts';
import { Timer, Zap } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormSection, SubmitButton, useSavedFlash } from '@/components/forms/form-section';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Input } from '@dishpatch/ui/components/input';
import { Switch } from '@dishpatch/ui/components/switch';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useGetOrderSettingsQuery, useSetOrderSettingsMutation } from '@/store/api/orders-api';

/** How a branch takes orders: auto-accept, and how long new orders wait before auto-reject. */
export function OrderSettingsForm({ branchId, canEdit }: { branchId: string; canEdit: boolean }) {
  const settings = useGetOrderSettingsQuery(branchId);
  if (!settings.data) {
    return settings.isError ? (
      <p className="text-sm text-destructive">{errorMessage(settings.error)}</p>
    ) : (
      <FullPageSpinner />
    );
  }
  return <Form key={JSON.stringify(settings.data)} initial={settings.data} canEdit={canEdit} />;
}

function Form({ initial, canEdit }: { initial: OrderSettings; canEdit: boolean }) {
  const [autoAccept, setAutoAccept] = useState(initial.autoAccept);
  const [timeout, setTimeoutMinutes] = useState(String(initial.acceptTimeoutMinutes));
  const [save, saving] = useSetOrderSettingsMutation();
  const [saved, flash] = useSavedFlash();
  const minutes = Number(timeout);
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 60;
  const dirty = autoAccept !== initial.autoAccept || minutes !== initial.acceptTimeoutMinutes;

  return (
    <form
      className="max-w-5xl"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        save({ branchId: initial.branchId, body: { autoAccept, acceptTimeoutMinutes: minutes } })
          .unwrap()
          .then(() => {
            flash();
            toast.success('Order settings saved');
          })
          .catch((err: unknown) => toast.error(errorMessage(err)));
      }}
    >
      <FormSection
        title="Taking orders"
        description="New orders wait on the board for someone to accept them, unless this branch accepts them automatically."
        footer={
          canEdit && (
            <SubmitButton pending={saving.isLoading} saved={saved} disabled={!dirty || !valid}>
              Save settings
            </SubmitButton>
          )
        }
      >
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border p-4">
          <Zap className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
          <span className="grid flex-1 gap-0.5">
            <span className="text-sm font-medium">Accept orders automatically</span>
            <span className="text-sm text-muted-foreground">
              Good for steady kitchens: orders go straight to “In the kitchen”.
            </span>
          </span>
          <Switch checked={autoAccept} onCheckedChange={setAutoAccept} disabled={!canEdit} />
        </label>
        <label className="flex items-start gap-3 rounded-2xl border p-4">
          <Timer className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
          <span className="grid flex-1 gap-0.5">
            <span className="text-sm font-medium">Reject if not accepted within</span>
            <span className="text-sm text-muted-foreground">
              So customers aren’t left waiting when nobody is watching the board. 1–60 minutes.
            </span>
          </span>
          <span className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={60}
              value={timeout}
              onChange={(e) => setTimeoutMinutes(e.target.value)}
              disabled={!canEdit || autoAccept}
              aria-invalid={!valid}
              aria-label="Minutes before automatic rejection"
              className="h-9 w-20 text-center"
            />
            <span className="text-sm text-muted-foreground">min</span>
          </span>
        </label>
      </FormSection>
    </form>
  );
}
