'use client';

import { BILLING_CURRENCY, zoneBody, type Zone } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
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
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Input } from '@dishpatch/ui/components/input';
import { SearchSelect } from '@dishpatch/ui/components/search-select';
import { Switch } from '@dishpatch/ui/components/switch';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { formatMoney, parseMoney, toAmount } from '@dishpatch/ui/lib/money';
import { CalendarDays, MapPinned, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { AddressSearch } from '@/components/maps/address-search';
import { LocationMap } from '@dishpatch/ui/components/location-map';
import { PageHeader } from '@/components/page-header';
import {
  useCreateZoneMutation,
  useOpsZonesQuery,
  useUpdateZoneMutation,
} from '@/store/api/logistics-api';

/** Ops: the delivery zones couriers apply to and shifts are planned in. */
export function ZonesPage() {
  const zones = useOpsZonesQuery();
  const [editing, setEditing] = useState<Zone | 'new' | null>(null);
  if (zones.isLoading) return <FullPageSpinner />;
  const list = zones.data ?? [];
  return (
    <>
      <PageHeader
        title="Zones"
        description="The areas couriers ride in. Applicants pick one; shifts are planned per zone."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> New zone
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState
          icon={MapPinned}
          title="No zones yet"
          description="Add the first area you’ll deliver in, like “Central London”."
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((z) => (
            <li key={z.id} className="grid gap-3 rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{z.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {z.city} · {z.radiusKm} km · {z.timezone.replaceAll('_', ' ')}
                  </p>
                  {z.surchargeMinor > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {formatMoney(z.surchargeMinor, BILLING_CURRENCY)} surcharge per delivery
                    </p>
                  )}
                </div>
                <Badge variant={z.active ? 'success' : 'neutral'}>
                  {z.active ? 'Open' : 'Closed'}
                </Badge>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(z)}>
                  <Pencil /> Edit
                </Button>
                <Link
                  href={`/ops/shifts?zone=${z.id}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium hover:bg-muted"
                >
                  <CalendarDays className="size-4" /> Shifts
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ZoneDialog
          zone={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function ZoneDialog({ zone, onClose }: { zone?: Zone; onClose: () => void }) {
  const [create, creating] = useCreateZoneMutation();
  const [update, updating] = useUpdateZoneMutation();
  const [values, setValues] = useState({
    name: zone?.name ?? '',
    city: zone?.city ?? '',
    center: zone?.center ?? null,
    radiusKm: String(zone?.radiusKm ?? 5),
    timezone: zone?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    active: zone?.active ?? true,
    surcharge: zone?.surchargeMinor ? toAmount(zone.surchargeMinor, BILLING_CURRENCY) : '',
  });
  const [focusKey, setFocusKey] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const timezones = useMemo(
    () =>
      Intl.supportedValuesOf('timeZone').map((tz) => ({
        value: tz,
        label: tz.replaceAll('_', ' '),
      })),
    [],
  );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { surcharge, ...rest } = values;
    const result = validate(zoneBody, {
      ...rest,
      radiusKm: Number(values.radiusKm),
      // Not an amount: NaN, which the check below refuses.
      surchargeMinor: surcharge.trim() ? (parseMoney(surcharge, BILLING_CURRENCY) ?? NaN) : 0,
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      if (zone) await update({ id: zone.id, ...result.data }).unwrap();
      else await create(result.data).unwrap();
      toast.success(zone ? 'Zone saved' : 'Zone added');
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{zone ? `Edit ${zone.name}` : 'New zone'}</DialogTitle>
          <DialogDescription>Set the centre on the map; the circle is the zone.</DialogDescription>
        </DialogHeader>
        <form id="zone-form" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="zone-name" label="Name" error={errors.name}>
              <Input
                id="zone-name"
                placeholder="Central London"
                value={values.name}
                onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
                {...invalid('zone-name', errors.name)}
              />
            </Field>
            <Field id="zone-city" label="City" error={errors.city}>
              <Input
                id="zone-city"
                value={values.city}
                onChange={(e) => setValues((v) => ({ ...v, city: e.target.value }))}
                {...invalid('zone-city', errors.city)}
              />
            </Field>
          </div>
          <AddressSearch
            placeholder="Search for the centre, e.g. Soho, London"
            onSelect={(r) => {
              setValues((v) => ({ ...v, center: r.location, city: v.city || r.address.city }));
              setFocusKey((k) => k + 1);
            }}
          />
          <div className="grid gap-1">
            <LocationMap
              position={values.center}
              radiusKm={Number(values.radiusKm) || 0}
              focusKey={focusKey}
              onPick={(center) => setValues((v) => ({ ...v, center }))}
              className="h-64 w-full ring-1 ring-border"
            />
            {errors.center && <FieldError>Pick the zone’s centre on the map</FieldError>}
          </div>
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field id="zone-radius" label="Radius (km)" error={errors.radiusKm}>
              <Input
                id="zone-radius"
                type="number"
                step="0.5"
                min={0.5}
                max={100}
                value={values.radiusKm}
                onChange={(e) => setValues((v) => ({ ...v, radiusKm: e.target.value }))}
                {...invalid('zone-radius', errors.radiusKm)}
              />
            </Field>
            <Field id="zone-tz" label="Time zone" error={errors.timezone}>
              <SearchSelect
                id="zone-tz"
                options={timezones}
                value={values.timezone}
                onValueChange={(timezone) => setValues((v) => ({ ...v, timezone }))}
                emptyMessage="No time zone matches that."
              />
            </Field>
          </div>
          <Field
            id="zone-surcharge"
            label="Surcharge per delivery (USD)"
            hint="Added to restaurants’ invoices for deliveries in this zone."
            error={errors.surchargeMinor && 'Enter an amount up to $100, or leave it empty'}
          >
            <Input
              id="zone-surcharge"
              inputMode="decimal"
              placeholder="0.00"
              value={values.surcharge}
              onChange={(e) => setValues((v) => ({ ...v, surcharge: e.target.value }))}
              {...invalid('zone-surcharge', errors.surchargeMinor)}
            />
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-muted/40 p-3">
            <span>
              <span className="block font-medium">Open to new couriers</span>
              <span className="text-sm text-muted-foreground">
                Closed zones don’t show on the application form.
              </span>
            </span>
            <Switch
              checked={values.active}
              onCheckedChange={(active) => setValues((v) => ({ ...v, active }))}
            />
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="zone-form"
            disabled={creating.isLoading || updating.isLoading}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
