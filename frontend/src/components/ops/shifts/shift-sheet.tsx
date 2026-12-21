'use client';

import type { Shift, Zone } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { SearchSelect } from '@dishpatch/ui/components/search-select';
import { Sheet } from '@dishpatch/ui/components/sheet';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { Ban, Pencil, Send, Trash2, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { shiftHours, zoneDate, zoneTime } from '@/lib/workforce';
import {
  useAssignCourierMutation,
  useCancelShiftMutation,
  useDeleteShiftMutation,
  useListCouriersQuery,
  usePublishShiftsMutation,
  useUnassignCourierMutation,
} from '@/store/api/logistics-api';
import { ShiftDialog } from './shift-dialog';

const ASSIGNMENT_LABELS = {
  scheduled: 'Scheduled',
  clocked_in: 'Clocked in',
  completed: 'Done',
  no_show: 'No-show',
  cancelled: 'Dropped',
} as const;
const ASSIGNMENT_TONES = {
  scheduled: 'neutral',
  clocked_in: 'success',
  completed: 'primary',
  no_show: 'destructive',
  cancelled: 'neutral',
} as const;

/** One shift: who's on it, and what ops can do with it. */
export function ShiftSheet({
  zone,
  shift,
  onClose,
}: {
  zone: Zone;
  shift: Shift;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [courierId, setCourierId] = useState<string | null>(null);
  const couriers = useListCouriersQuery({ status: 'active', zoneId: zone.id, limit: 100 });
  const [assign, assigning] = useAssignCourierMutation();
  const [unassign] = useUnassignCourierMutation();
  const [publish, publishing] = usePublishShiftsMutation();
  const [cancel, cancelling] = useCancelShiftMutation();
  const [remove, removing] = useDeleteShiftMutation();

  const run = (action: Promise<unknown>, done: string, after?: () => void) =>
    void action.then(
      () => {
        toast.success(done);
        after?.();
      },
      (error: unknown) => toast.error(errorMessage(error)),
    );

  const on = new Set(
    shift.assignments.filter((a) => a.status !== 'cancelled').map((a) => a.courierId),
  );
  const options = (couriers.data?.couriers ?? [])
    .filter((c) => !on.has(c.id))
    .map((c) => ({ value: c.id, label: c.name, description: c.phone }));
  const over = new Date(shift.endsAt) <= new Date();
  const editable = shift.status !== 'cancelled' && !over;
  const visible = shift.assignments.filter((a) => a.status !== 'cancelled');

  return (
    <>
      <Sheet
        open
        onOpenChange={(open) => !open && onClose()}
        title={shiftHours(shift.startsAt, shift.endsAt, zone.timezone)}
        description={`${zoneDate(shift.startsAt, zone.timezone, { weekday: 'long' })} · ${zone.name}`}
        actions={
          <Badge
            variant={
              shift.status === 'published'
                ? 'success'
                : shift.status === 'draft'
                  ? 'warning'
                  : 'neutral'
            }
          >
            {{ draft: 'Draft', published: 'Published', cancelled: 'Cancelled' }[shift.status]}
          </Badge>
        }
        footer={
          editable ? (
            <div className="flex flex-wrap gap-2">
              {shift.status === 'draft' && (
                <Button
                  disabled={publishing.isLoading}
                  onClick={() => run(publish([shift.id]).unwrap(), 'Shift published')}
                >
                  <Send /> Publish
                </Button>
              )}
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil /> Edit
              </Button>
              {shift.status === 'draft' && shift.filled === 0 ? (
                <Button
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={removing.isLoading}
                  onClick={() => run(remove(shift.id).unwrap(), 'Shift deleted', onClose)}
                >
                  <Trash2 /> Delete
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={cancelling.isLoading}
                  onClick={() => {
                    if (
                      shift.filled === 0 ||
                      window.confirm(`Cancel this shift? ${shift.filled} courier(s) come off it.`)
                    ) {
                      run(cancel(shift.id).unwrap(), 'Shift cancelled');
                    }
                  }}
                >
                  <Ban /> Cancel shift
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-muted/50 p-4">
              <p className="text-sm text-muted-foreground">Staffed</p>
              <p className="font-heading text-2xl font-semibold tabular-nums">
                {shift.filled}/{shift.capacity}
              </p>
            </div>
            <div className="rounded-2xl bg-muted/50 p-4">
              <p className="text-sm text-muted-foreground">Clocked in</p>
              <p className="font-heading text-2xl font-semibold tabular-nums">
                {shift.assignments.filter((a) => a.status === 'clocked_in').length}
              </p>
            </div>
          </div>
          {shift.notes && <p className="rounded-2xl border p-3 text-sm">{shift.notes}</p>}

          <section className="grid gap-2">
            <h3 className="font-semibold">Couriers</h3>
            {visible.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nobody yet.{' '}
                {shift.status === 'draft'
                  ? 'Couriers can sign up once it’s published, or you can add them now.'
                  : 'Couriers in this zone can sign up from their app.'}
              </p>
            ) : (
              <ul className="divide-y rounded-2xl border">
                {visible.map((a) => (
                  <li key={a.courierId} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{a.courierName}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.source === 'assigned' ? 'Added by ops' : 'Signed up'}
                        {a.clockedInAt && ` · in at ${zoneTime(a.clockedInAt, zone.timezone)}`}
                        {a.clockedOutAt && ` · out at ${zoneTime(a.clockedOutAt, zone.timezone)}`}
                      </p>
                    </div>
                    <Badge size="sm" variant={ASSIGNMENT_TONES[a.status]}>
                      {ASSIGNMENT_LABELS[a.status]}
                    </Badge>
                    {a.status === 'scheduled' && editable && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Take ${a.courierName} off this shift`}
                        onClick={() =>
                          run(
                            unassign({ shiftId: shift.id, courierId: a.courierId }).unwrap(),
                            `${a.courierName} taken off`,
                          )
                        }
                      >
                        <UserMinus />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {editable && shift.filled < shift.capacity && (
            <section className="grid gap-2">
              <h3 className="font-semibold">Add a courier</h3>
              <div className="flex gap-2">
                <SearchSelect
                  className="flex-1"
                  options={options}
                  value={courierId}
                  onValueChange={setCourierId}
                  placeholder={
                    options.length ? 'Search active couriers' : 'No one free in this zone'
                  }
                  emptyMessage="No active courier matches."
                  disabled={options.length === 0}
                />
                <Button
                  disabled={!courierId || assigning.isLoading}
                  onClick={() =>
                    run(
                      assign({ shiftId: shift.id, courierId: courierId! }).unwrap(),
                      'Courier added',
                      () => setCourierId(null),
                    )
                  }
                >
                  <UserPlus /> Add
                </Button>
              </div>
            </section>
          )}
        </div>
      </Sheet>
      {editing && <ShiftDialog zone={zone} shift={shift} onClose={() => setEditing(false)} />}
    </>
  );
}
