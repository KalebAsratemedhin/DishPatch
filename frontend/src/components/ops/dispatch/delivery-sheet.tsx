'use client';

import type { DeliveryDetail, DispatchCandidate } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { LiveMap, type MapMarker } from '@dishpatch/ui/components/live-map';
import { Sheet } from '@dishpatch/ui/components/sheet';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { Camera, MapPin, Store, UserMinus, UserPlus } from 'lucide-react';
import { useMemo } from 'react';
import { toast } from 'sonner';
import { AVAILABILITY_LABELS, VEHICLE_LABELS } from '@/lib/workforce';
import {
  useAssignDeliveryMutation,
  useDeliveryCandidatesQuery,
  useDeliveryProofMutation,
  useDeliveryQuery,
  useDeliveryTrailQuery,
  useUnassignDeliveryMutation,
} from '@/store/api/logistics-api';
import { DELIVERY_STATUS_LABELS, FAILURE_LABELS, time } from './labels';

const OFFER_LABELS = {
  pending: 'Deciding',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'No answer',
  withdrawn: 'Withdrawn',
} as const;

/** One delivery: where it's going, who had offers, and assigning a courier by hand. */
export function DeliverySheet({ id, onClose }: { id: string; onClose: () => void }) {
  const delivery = useDeliveryQuery(id, { pollingInterval: 5000 });
  const d = delivery.data;
  const reassignable =
    d && ['pending_assignment', 'assigned', 'courier_at_pickup'].includes(d.status);
  const candidates = useDeliveryCandidatesQuery(id, {
    skip: !reassignable,
    pollingInterval: 10_000,
  });
  const [assign, assigning] = useAssignDeliveryMutation();
  const [unassign, unassigning] = useUnassignDeliveryMutation();
  const [proof] = useDeliveryProofMutation();

  const run = (action: Promise<unknown>, done: string) =>
    void action.then(
      () => toast.success(done),
      (e: unknown) => toast.error(errorMessage(e)),
    );

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={d ? `#${d.orderNumber} · ${d.restaurantName}` : 'Delivery'}
      description={d ? DELIVERY_STATUS_LABELS[d.status] : undefined}
      actions={
        d?.unassignableSince ? <Badge variant="destructive">No courier in time</Badge> : undefined
      }
    >
      {!d ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <div className="grid gap-6">
          <Route delivery={d} />
          <div className="grid gap-3 text-sm">
            <Place
              icon={Store}
              label={`Pickup · ready ${time(d.readyAt)}`}
              name={d.pickup.name}
              place={d.pickup}
            />
            <Place
              icon={MapPin}
              label={`Drop-off · ${d.distanceKm} km`}
              name={d.dropoff.name}
              place={d.dropoff}
            />
          </div>

          {d.courier && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/50 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{d.courier.name}</p>
                <p className="text-sm text-muted-foreground">
                  {VEHICLE_LABELS[d.courier.vehicle]} · {d.courier.phone}
                </p>
                <p className="text-sm text-muted-foreground">
                  Pickup ~{time(d.pickupEtaAt)} · drop-off ~{time(d.dropoffEtaAt)}
                </p>
              </div>
              {(d.status === 'assigned' || d.status === 'courier_at_pickup') && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={unassigning.isLoading}
                  onClick={() => run(unassign(d.id).unwrap(), 'Back in the queue')}
                >
                  <UserMinus /> Unassign
                </Button>
              )}
            </div>
          )}

          {d.failure && (
            <p className="rounded-2xl bg-destructive/10 p-3 text-sm text-destructive">
              {FAILURE_LABELS[d.failure.reason]}
              {d.failure.note && `: ${d.failure.note}`}
            </p>
          )}
          {d.hasProof && (
            <Button
              variant="outline"
              className="justify-self-start"
              onClick={() =>
                void proof(d.id)
                  .unwrap()
                  .then(({ url }) => window.open(url, '_blank', 'noopener'))
                  .catch((e: unknown) => toast.error(errorMessage(e)))
              }
            >
              <Camera /> Proof of delivery
            </Button>
          )}

          {reassignable && (
            <section className="grid gap-2">
              <h3 className="font-semibold">{d.courier ? 'Reassign to' : 'Assign a courier'}</h3>
              {candidates.isLoading ? (
                <Skeleton className="h-24 rounded-2xl" />
              ) : (candidates.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nobody is on shift.</p>
              ) : (
                <ul className="divide-y rounded-2xl border">
                  {candidates.data!.map((c) => (
                    <Candidate
                      key={c.courierId}
                      candidate={c}
                      disabled={assigning.isLoading}
                      onAssign={() =>
                        run(
                          assign({ id: d.id, courierId: c.courierId }).unwrap(),
                          `Assigned to ${c.name}`,
                        )
                      }
                    />
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                Ranked as auto-dispatch would. Only available couriers can be assigned.
              </p>
            </section>
          )}

          {d.offers.length > 0 && (
            <section className="grid gap-2">
              <h3 className="font-semibold">Offers</h3>
              <ul className="grid gap-1 text-sm">
                {d.offers.map((o, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>
                      {o.courierName}
                      <span className="text-muted-foreground">
                        {' '}
                        · {time(o.offeredAt)}
                        {o.etaMinutes !== null && ` · ${o.etaMinutes} min away`}
                      </span>
                    </span>
                    <Badge size="sm" variant={o.status === 'accepted' ? 'success' : 'neutral'}>
                      {OFFER_LABELS[o.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid gap-2">
            <h3 className="font-semibold">History</h3>
            <ol className="grid gap-2 border-l pl-4 text-sm">
              {[...d.history].reverse().map((h, i) => (
                <li key={i} className="relative">
                  <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-primary" />
                  <p className="font-medium">{DELIVERY_STATUS_LABELS[h.to]}</p>
                  <p className="text-xs text-muted-foreground">
                    {time(h.at)}
                    {h.by && ` · ${h.by}`}
                    {h.note && ` · ${h.note}`}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Sheet>
  );
}

/** Pickup, drop-off, and where the courier has been so far. */
function Route({ delivery: d }: { delivery: DeliveryDetail }) {
  const moving = d.courier !== null && !['delivered', 'failed', 'cancelled'].includes(d.status);
  const trail = useDeliveryTrailQuery(d.id, { pollingInterval: moving ? 10_000 : 0 });
  const points = trail.data?.points;
  const { pickup, dropoff } = d;
  const courier = moving ? d.courier?.name : undefined;
  const markers = useMemo((): MapMarker[] => {
    const at = points?.at(-1);
    return [
      { id: 'pickup', kind: 'restaurant', position: pickup.location, label: pickup.name },
      { id: 'dropoff', kind: 'home', position: dropoff.location, label: dropoff.name },
      ...(courier && at
        ? [{ id: 'courier', kind: 'courier' as const, position: at, label: courier }]
        : []),
    ];
  }, [points, pickup, dropoff, courier]);
  return <LiveMap markers={markers} path={points} label="Map of the delivery" className="h-60" />;
}

function Place({
  icon: Icon,
  label,
  name,
  place,
}: {
  icon: typeof Store;
  label: string;
  name: string;
  place: {
    address: { line1: string; city: string; postalCode: string | null };
    phone: string | null;
    instructions: string | null;
  };
}) {
  return (
    <div className="flex gap-3 rounded-2xl border p-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-medium">{name}</p>
        <p>
          {place.address.line1},{' '}
          {[place.address.postalCode, place.address.city].filter(Boolean).join(' ')}
        </p>
        {place.phone && <p className="text-muted-foreground">{place.phone}</p>}
        {place.instructions && <p className="text-muted-foreground">“{place.instructions}”</p>}
      </div>
    </div>
  );
}

function Candidate({
  candidate: c,
  disabled,
  onAssign,
}: {
  candidate: DispatchCandidate;
  disabled: boolean;
  onAssign: () => void;
}) {
  const available = c.availability === 'available';
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium">
          {c.name}
          {c.score !== null && (
            <span className="rounded-md bg-primary/10 px-1.5 text-xs text-primary tabular-nums">
              {Math.round(c.score * 100)}
            </span>
          )}
        </p>
        <p className={cn('text-xs', c.blocker ? 'text-warning' : 'text-muted-foreground')}>
          {VEHICLE_LABELS[c.vehicle]}
          {c.distanceKm !== null ? ` · ${c.distanceKm} km` : ' · no location'}
          {c.etaMinutes !== null && ` · ~${c.etaMinutes} min`}
          {c.blocker
            ? ` · ${c.blocker}`
            : !available
              ? ` · ${AVAILABILITY_LABELS[c.availability]}`
              : ''}
        </p>
      </div>
      <Button
        size="sm"
        variant={c.score !== null ? 'default' : 'outline'}
        disabled={disabled || !available}
        onClick={onAssign}
      >
        <UserPlus /> Assign
      </Button>
    </li>
  );
}
