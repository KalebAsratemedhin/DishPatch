'use client';

import { shiftBody, type Shift, type Zone } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { DatePicker } from '@dishpatch/ui/components/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { TimePicker } from '@dishpatch/ui/components/time-picker';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useCreateShiftMutation, useUpdateShiftMutation } from '@/store/api/logistics-api';
import { localDate, localTime } from './week';

/** Creating a shift, or changing one's time, capacity and notes. */
export function ShiftDialog({
  zone,
  shift,
  date,
  onClose,
}: {
  zone: Zone;
  shift?: Shift;
  date?: string;
  onClose: () => void;
}) {
  const [create, creating] = useCreateShiftMutation();
  const [update, updating] = useUpdateShiftMutation();
  const [values, setValues] = useState(() => ({
    date: shift ? localDate(shift.startsAt, zone.timezone) : (date ?? ''),
    start: shift ? localTime(shift.startsAt, zone.timezone) : '11:00',
    end: shift ? localTime(shift.endsAt, zone.timezone) : '15:00',
    capacity: String(shift?.capacity ?? 4),
    notes: shift?.notes ?? '',
  }));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(shiftBody, {
      ...values,
      zoneId: zone.id,
      capacity: Number(values.capacity),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      if (shift) {
        const { date, start, end, capacity, notes } = result.data;
        await update({ id: shift.id, date, start, end, capacity, notes }).unwrap();
      } else {
        await create(result.data).unwrap();
      }
      toast.success(shift ? 'Shift updated' : 'Draft shift added');
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const overnight = values.end <= values.start;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{shift ? 'Edit shift' : 'New shift'}</DialogTitle>
          <DialogDescription>
            {zone.name}, in {zone.timezone.replaceAll('_', ' ')} time.
            {!shift && ' It starts as a draft: publish it when the week looks right.'}
          </DialogDescription>
        </DialogHeader>
        <form id="shift-form" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <Field id="shift-date" label="Date" error={errors.date}>
            <DatePicker
              id="shift-date"
              value={values.date || null}
              onChange={(d) => setValues((v) => ({ ...v, date: d ?? '' }))}
              invalid={Boolean(errors.date)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="shift-start" label="Starts" error={errors.start}>
              <TimePicker
                aria-label="Starts"
                value={values.start}
                minuteStep={15}
                onChange={(start) => setValues((v) => ({ ...v, start }))}
              />
            </Field>
            <Field
              id="shift-end"
              label="Ends"
              error={errors.end}
              hint={overnight ? 'Ends the next day' : undefined}
            >
              <TimePicker
                aria-label="Ends"
                value={values.end}
                minuteStep={15}
                onChange={(end) => setValues((v) => ({ ...v, end }))}
              />
            </Field>
          </div>
          <Field id="shift-capacity" label="Couriers needed" error={errors.capacity}>
            <Input
              id="shift-capacity"
              type="number"
              inputMode="numeric"
              min={1}
              max={200}
              value={values.capacity}
              onChange={(e) => setValues((v) => ({ ...v, capacity: e.target.value }))}
              {...invalid('shift-capacity', errors.capacity)}
            />
          </Field>
          <Field id="shift-notes" label="Notes for couriers" optional error={errors.notes}>
            <Textarea
              id="shift-notes"
              rows={2}
              maxLength={300}
              value={values.notes}
              onChange={(e) => setValues((v) => ({ ...v, notes: e.target.value }))}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="shift-form"
            disabled={creating.isLoading || updating.isLoading}
          >
            {shift ? 'Save' : 'Add shift'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
