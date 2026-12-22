'use client';

import type { Delivery, DispatchCourier } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Select } from '@dishpatch/ui/components/select';
import { cn } from '@dishpatch/ui/lib/utils';
import { AlertTriangle, Bike, Clock, MapPin, Settings2, Store } from 'lucide-react';
import { useState } from 'react';
import { useNow } from '@/components/orders/use-now';
import { PageHeader } from '@/components/page-header';
import { AVAILABILITY_LABELS, AVAILABILITY_TONES, VEHICLE_LABELS } from '@/lib/workforce';
import { useDispatchBoardQuery, useOpsZonesQuery } from '@/store/api/logistics-api';
import { DispatchMap } from './dispatch-map';
import { DeliverySheet } from './delivery-sheet';
import { DELIVERY_STATUS_LABELS, FAILURE_LABELS, relative, time } from './labels';
import { SettingsDialog } from './settings-dialog';

const ALL = 'all';

/** Ops: deliveries waiting for a courier, those under way, and who's on shift. */
export function DispatchBoard() {
  const [zone, setZone] = useState<string>(ALL);
  const zones = useOpsZonesQuery();
  const board = useDispatchBoardQuery(zone === ALL ? undefined : zone, { pollingInterval: 5000 });
  const [open, setOpen] = useState<string | null>(null);
  const [tuning, setTuning] = useState(false);
  const now = useNow(15_000);

  if (board.isLoading) return <FullPageSpinner />;
  const data = board.data ?? { unassigned: [], active: [], recent: [], couriers: [] };
  const stuck = data.unassigned.filter((d) => d.unassignableSince).length;

  return (
    <>
      <PageHeader
        title="Dispatch"
        description="Jobs are offered to the best-placed courier automatically. Step in when one gets stuck."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Zone"
              className="w-44"
              value={zone}
              onValueChange={(v) => setZone(v ?? ALL)}
              options={[
                { value: ALL, label: 'All zones' },
                ...(zones.data ?? []).map((z) => ({ value: z.id, label: z.name })),
              ]}
            />
            <Button variant="outline" onClick={() => setTuning(true)}>
              <Settings2 /> Settings
            </Button>
          </div>
        }
      />

      <DispatchMap board={data} onOpen={setOpen} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
        <div className="grid gap-6">
          <Column
            title="Waiting for a courier"
            count={data.unassigned.length}
            note={stuck > 0 ? `${stuck} stuck` : undefined}
            empty="Nothing waiting."
          >
            {data.unassigned.map((d) => (
              <DeliveryRow key={d.id} d={d} now={now} onOpen={() => setOpen(d.id)} />
            ))}
          </Column>
          <Column title="Under way" count={data.active.length} empty="No deliveries under way.">
            {data.active.map((d) => (
              <DeliveryRow key={d.id} d={d} now={now} onOpen={() => setOpen(d.id)} />
            ))}
          </Column>
          <Column title="Last 3 hours" count={data.recent.length} empty="Nothing finished yet.">
            {data.recent.map((d) => (
              <DeliveryRow key={d.id} d={d} now={now} onOpen={() => setOpen(d.id)} />
            ))}
          </Column>
        </div>

        <Column
          title="Couriers on shift"
          count={data.couriers.length}
          empty="Nobody is clocked in."
        >
          {data.couriers.map((c) => (
            <CourierRow
              key={c.id}
              c={c}
              now={now}
              onOpen={c.deliveryId ? () => setOpen(c.deliveryId!) : undefined}
            />
          ))}
        </Column>
      </div>

      {open && <DeliverySheet id={open} onClose={() => setOpen(null)} />}
      {tuning && <SettingsDialog onClose={() => setTuning(false)} />}
    </>
  );
}

function Column({
  title,
  count,
  note,
  empty,
  children,
}: {
  title: string;
  count: number;
  note?: string;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-2">
      <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
        {title}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">{count}</span>
        {note && (
          <Badge variant="destructive" size="sm">
            {note}
          </Badge>
        )}
      </h2>
      {count === 0 ? (
        <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">{children}</ul>
      )}
    </section>
  );
}

function DeliveryRow({ d, now, onOpen }: { d: Delivery; now: number; onOpen: () => void }) {
  const done = ['delivered', 'failed', 'cancelled'].includes(d.status);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'grid w-full gap-1 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/50',
          d.unassignableSince && 'bg-destructive/6',
        )}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">#{d.orderNumber}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <Store className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{d.restaurantName}</span>
          </span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <MapPin className="size-3.5" /> {d.distanceKm} km
          </span>
          <Badge
            size="sm"
            className="ml-auto"
            variant={
              d.status === 'delivered'
                ? 'success'
                : d.status === 'failed' || d.unassignableSince
                  ? 'destructive'
                  : d.courier
                    ? 'primary'
                    : 'warning'
            }
          >
            {d.unassignableSince && <AlertTriangle />}
            {DELIVERY_STATUS_LABELS[d.status]}
          </Badge>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {d.courier ? (
            <span className="flex items-center gap-1.5 text-foreground">
              <Bike className="size-3.5" /> {d.courier.name}
            </span>
          ) : d.offer ? (
            <span>Offered to {d.offer.courierName}</span>
          ) : null}
          {!done && (
            <span className="flex items-center gap-1.5">
              <Clock className="size-3.5" /> Ready {relative(d.readyAt, now)}
            </span>
          )}
          {d.status === 'assigned' && d.pickupEtaAt && <span>Pickup ~{time(d.pickupEtaAt)}</span>}
          {d.status === 'picked_up' && d.dropoffEtaAt && (
            <span>Drop-off ~{time(d.dropoffEtaAt)}</span>
          )}
          {!d.courier && d.attempts > 0 && <span>{d.attempts} offers</span>}
          {d.status === 'delivered' && <span>at {time(d.deliveredAt)}</span>}
          {d.failure && <span>{FAILURE_LABELS[d.failure.reason]}</span>}
          {d.zone && <span>{d.zone.name}</span>}
        </p>
      </button>
    </li>
  );
}

function CourierRow({ c, now, onOpen }: { c: DispatchCourier; now: number; onOpen?: () => void }) {
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{c.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {VEHICLE_LABELS[c.vehicle]} · {c.zone.name}
          {c.location ? ` · seen ${relative(c.location.at, now)}` : ' · no location'}
          {c.shiftEndsAt && ` · until ${time(c.shiftEndsAt)}`}
        </p>
      </div>
      <Badge
        size="sm"
        variant={c.offeredDeliveryId ? 'warning' : AVAILABILITY_TONES[c.availability]}
      >
        {c.offeredDeliveryId ? 'Offered a job' : AVAILABILITY_LABELS[c.availability]}
      </Badge>
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50"
        >
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3 text-sm">{body}</div>
      )}
    </li>
  );
}
