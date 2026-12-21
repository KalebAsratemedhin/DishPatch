'use client';

import { dispatchSettingsBody, type DispatchSettings } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  useDispatchSettingsQuery,
  useSetDispatchSettingsMutation,
} from '@/store/api/logistics-api';

const WEIGHTS = [
  { key: 'eta', label: 'Closeness', help: 'Travel time to the restaurant' },
  { key: 'readiness', label: 'Timing', help: 'Arrives as the food is ready' },
  { key: 'workload', label: 'Fairness', help: 'Fewer jobs in the last 2 hours' },
  { key: 'rating', label: 'Rating', help: 'Courier rating' },
] as const;

const NUMBERS = [
  { key: 'offerTimeoutSeconds', label: 'Time to accept', unit: 'seconds', step: 1 },
  { key: 'leadMinutes', label: 'Offer ahead of ready', unit: 'minutes', step: 1 },
  { key: 'maxRadiusKm', label: 'Search radius', unit: 'km', step: 0.5 },
  { key: 'unassignableAfterMinutes', label: 'Flag after ready', unit: 'minutes', step: 1 },
] as const;

/** How auto-dispatch ranks couriers and paces offers. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useDispatchSettingsQuery();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Dispatch settings</DialogTitle>
          <DialogDescription>
            Each offer goes to the courier with the best weighted score. Changes apply to the next
            offer.
          </DialogDescription>
        </DialogHeader>
        {settings.data && <Form initial={settings.data} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function Form({ initial, onClose }: { initial: DispatchSettings; onClose: () => void }) {
  const [save, saving] = useSetDispatchSettingsMutation();
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    Object.fromEntries(WEIGHTS.map((w) => [w.key, String(initial.weights[w.key])])),
  );
  const [numbers, setNumbers] = useState<Record<string, string>>(() =>
    Object.fromEntries(NUMBERS.map((n) => [n.key, String(initial[n.key])])),
  );
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = dispatchSettingsBody.safeParse({
      weights: Object.fromEntries(WEIGHTS.map((w) => [w.key, Number(weights[w.key])])),
      ...Object.fromEntries(NUMBERS.map((n) => [n.key, Number(numbers[n.key])])),
    });
    if (!parsed.success) {
      setError('Check the numbers: weights 0–10, at least 15 seconds to accept.');
      return;
    }
    void save(parsed.data)
      .unwrap()
      .then(() => {
        toast.success('Dispatch settings saved');
        onClose();
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-semibold">Ranking weights (0–10)</legend>
        <div className="grid grid-cols-2 gap-3">
          {WEIGHTS.map((w) => (
            <Field key={w.key} id={`w-${w.key}`} label={w.label} hint={w.help}>
              <Input
                id={`w-${w.key}`}
                type="number"
                inputMode="decimal"
                min={0}
                max={10}
                step={0.5}
                value={weights[w.key]}
                onChange={(e) => setWeights((v) => ({ ...v, [w.key]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        {NUMBERS.map((n) => (
          <Field key={n.key} id={n.key} label={n.label} hint={n.unit}>
            <Input
              id={n.key}
              type="number"
              inputMode="decimal"
              step={n.step}
              value={numbers[n.key]}
              onChange={(e) => setNumbers((v) => ({ ...v, [n.key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving.isLoading}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
