'use client';

import { shiftTemplateBody, type ShiftTemplate, type Zone } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field, FieldError, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { TimePicker } from '@dishpatch/ui/components/time-picker';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { cn } from '@dishpatch/ui/lib/utils';
import { CalendarRange, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import {
  useCreateShiftTemplateMutation,
  useDeleteShiftTemplateMutation,
  useShiftTemplatesQuery,
  useUpdateShiftTemplateMutation,
} from '@/store/api/logistics-api';
import { WEEKDAYS } from './week';

const hhmm = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString(undefined, {
    timeZone: 'UTC',
    hour: 'numeric',
    minute: '2-digit',
  });
};

/** A zone's repeating shifts, used to fill a week with drafts. */
export function Templates({ zone }: { zone: Zone }) {
  const templates = useShiftTemplatesQuery(zone.id);
  const [remove] = useDeleteShiftTemplateMutation();
  const [editing, setEditing] = useState<ShiftTemplate | 'new' | null>(null);

  if (templates.isLoading) return <Skeleton className="h-40 rounded-2xl" />;
  const list = templates.data ?? [];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          The shifts {zone.name} runs most weeks. “Fill week from templates” on the calendar turns
          them into drafts you can adjust before publishing.
        </p>
        <Button onClick={() => setEditing('new')}>
          <Plus /> New template
        </Button>
      </div>
      {list.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="No templates yet"
          description="Add your usual lunch and dinner shifts once, then fill each week in a click."
        />
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-2xl border bg-card p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t.name}</p>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {hhmm(t.start)} – {hhmm(t.end)} · {t.capacity} couriers
                </p>
                <p className="mt-2 flex gap-1">
                  {WEEKDAYS.map((d, i) => (
                    <span
                      key={d}
                      className={cn(
                        'rounded-md px-1.5 py-0.5 text-[0.7rem] font-medium',
                        t.weekdays.includes(i)
                          ? 'bg-primary/12 text-primary'
                          : 'text-muted-foreground/50',
                      )}
                    >
                      {d}
                    </span>
                  ))}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Edit"
                onClick={() => setEditing(t)}
              >
                <Pencil />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Delete"
                onClick={() =>
                  void remove(t.id)
                    .unwrap()
                    .then(() => toast.success('Template deleted'))
                    .catch((e: unknown) => toast.error(errorMessage(e)))
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <TemplateDialog
          zone={zone}
          template={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function TemplateDialog({
  zone,
  template,
  onClose,
}: {
  zone: Zone;
  template?: ShiftTemplate;
  onClose: () => void;
}) {
  const [create, creating] = useCreateShiftTemplateMutation();
  const [update, updating] = useUpdateShiftTemplateMutation();
  const [values, setValues] = useState({
    name: template?.name ?? '',
    weekdays: template?.weekdays ?? [0, 1, 2, 3, 4],
    start: template?.start ?? '11:00',
    end: template?.end ?? '15:00',
    capacity: String(template?.capacity ?? 4),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(shiftTemplateBody, {
      ...values,
      zoneId: zone.id,
      capacity: Number(values.capacity),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      if (template) await update({ id: template.id, ...result.data }).unwrap();
      else await create(result.data).unwrap();
      toast.success('Template saved');
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{template ? 'Edit template' : 'New template'}</DialogTitle>
          <DialogDescription>Weeks you’ve already filled don’t change.</DialogDescription>
        </DialogHeader>
        <form id="template-form" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <Field id="tpl-name" label="Name" error={errors.name}>
            <Input
              id="tpl-name"
              placeholder="Weekday lunch"
              value={values.name}
              onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
              {...invalid('tpl-name', errors.name)}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Days</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d, i) => {
                const on = values.weekdays.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setValues((v) => ({
                        ...v,
                        weekdays: on
                          ? v.weekdays.filter((x) => x !== i)
                          : [...v.weekdays, i].sort(),
                      }))
                    }
                    className={cn(
                      'h-10 w-12 rounded-xl border text-sm font-medium transition-colors',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            {errors.weekdays && <FieldError>{errors.weekdays}</FieldError>}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field id="tpl-start" label="Starts" error={errors.start}>
              <TimePicker
                aria-label="Starts"
                value={values.start}
                minuteStep={15}
                onChange={(start) => setValues((v) => ({ ...v, start }))}
              />
            </Field>
            <Field id="tpl-end" label="Ends" error={errors.end}>
              <TimePicker
                aria-label="Ends"
                value={values.end}
                minuteStep={15}
                onChange={(end) => setValues((v) => ({ ...v, end }))}
              />
            </Field>
          </div>
          <Field id="tpl-capacity" label="Couriers needed" error={errors.capacity}>
            <Input
              id="tpl-capacity"
              type="number"
              min={1}
              max={200}
              value={values.capacity}
              onChange={(e) => setValues((v) => ({ ...v, capacity: e.target.value }))}
              {...invalid('tpl-capacity', errors.capacity)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="template-form"
            disabled={creating.isLoading || updating.isLoading}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
