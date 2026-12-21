'use client';

import {
  courierApplicationBody,
  MOTORISED,
  VEHICLES,
  type Courier,
  type Vehicle,
  type Zone,
} from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { ChoiceCards } from '@dishpatch/ui/components/choice-cards';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Input } from '@dishpatch/ui/components/input';
import { Select } from '@dishpatch/ui/components/select';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { Bike, Car, Phone, Zap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { VEHICLE_LABELS } from '@/lib/workforce';
import { useApplyToDeliverMutation, useCourierZonesQuery } from '@/store/api/logistics-api';
import { useCourier } from './use-courier';

const VEHICLE_ICONS: Record<Vehicle, typeof Bike> = {
  bicycle: Bike,
  e_bike: Zap,
  scooter: Zap,
  motorbike: Bike,
  car: Car,
};

/** Applying to deliver with Dishpatch. */
export function ApplyForm() {
  const router = useRouter();
  const me = useCourier();
  const zones = useCourierZonesQuery();
  const reapplying = me.courier?.status === 'rejected';

  // Already applied: their status page.
  useEffect(() => {
    if (me.courier && me.courier.status !== 'rejected') router.replace('/courier');
  }, [me.courier, router]);

  if (me.staff) {
    return (
      <FullPageMessage
        title="Staff accounts can’t deliver"
        description="Sign up with a separate account to apply as a courier."
      />
    );
  }
  if (me.isLoading || zones.isLoading) return <FullPageSpinner />;
  return <Form zones={zones.data ?? []} previous={reapplying ? me.courier! : null} />;
}

function Form({ zones, previous }: { zones: Zone[]; previous: Courier | null }) {
  const router = useRouter();
  const reapplying = previous !== null;
  const [apply, applying] = useApplyToDeliverMutation();
  const [values, setValues] = useState({
    phone: previous?.phone ?? '',
    zoneId: previous?.zone.id ?? '',
    vehicle: previous?.vehicle ?? ('bicycle' as Vehicle),
    vehiclePlate: previous?.vehiclePlate ?? '',
    about: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(courierApplicationBody, values);
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await apply(result.data).unwrap();
      router.replace('/courier');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const motorised = MOTORISED.includes(values.vehicle);
  const zoneOptions = zones.map((z) => ({
    value: z.id,
    label: z.name,
    description: z.city,
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-12">
      <div className="rounded-3xl bg-espresso p-6 text-cream sm:p-8 lg:sticky lg:top-20">
        <p className="text-xs tracking-[0.2em] text-saffron uppercase">Deliver with Dishpatch</p>
        <h1 className="mt-2 font-heading text-3xl font-semibold sm:text-4xl">
          {reapplying ? 'Apply again' : 'Ride with us'}
        </h1>
        <p className="mt-2 text-cream/75">
          Pick shifts that suit you, ride in your own area, and get paid for every hour on shift.
        </p>
        {previous?.statusNote && (
          <p className="mt-4 rounded-xl bg-cream/10 px-3 py-2 text-sm">
            Last time: {previous.statusNote}
          </p>
        )}
      </div>

      {zoneOptions.length === 0 ? (
        <FullPageMessage
          title="We aren’t hiring couriers yet"
          description="No delivery areas are open right now. Check back soon."
        />
      ) : (
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <FormError message={formError} />
          <Field id="zone" label="Where do you want to deliver?" error={errors.zoneId}>
            <Select
              id="zone"
              options={zoneOptions}
              value={values.zoneId || null}
              onValueChange={(zoneId) => setValues((v) => ({ ...v, zoneId }))}
              placeholder="Choose an area"
              {...invalid('zone', errors.zoneId)}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">How will you get around?</legend>
            <ChoiceCards
              name="vehicle"
              columns={2}
              value={values.vehicle}
              onValueChange={(vehicle) => setValues((v) => ({ ...v, vehicle }))}
              options={VEHICLES.map((v) => ({
                value: v,
                label: VEHICLE_LABELS[v],
                icon: VEHICLE_ICONS[v],
              }))}
            />
          </fieldset>
          {motorised && (
            <Field id="plate" label="Plate number" error={errors.vehiclePlate}>
              <Input
                id="plate"
                value={values.vehiclePlate}
                autoCapitalize="characters"
                onChange={(e) => setValues((v) => ({ ...v, vehiclePlate: e.target.value }))}
                {...invalid('plate', errors.vehiclePlate)}
              />
            </Field>
          )}
          <Field id="phone" label="Phone" icon={Phone} error={errors.phone}>
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              value={values.phone}
              onChange={(e) => setValues((v) => ({ ...v, phone: e.target.value }))}
              {...invalid('phone', errors.phone)}
            />
          </Field>
          <Field
            id="about"
            label="About you"
            optional
            hint="Delivery experience, when you can work, languages."
          >
            <Textarea
              id="about"
              rows={3}
              maxLength={1000}
              value={values.about}
              onChange={(e) => setValues((v) => ({ ...v, about: e.target.value }))}
            />
          </Field>
          <p className="text-sm text-muted-foreground">
            Next you’ll upload your documents: photo ID and proof of your right to work
            {motorised ? ', plus your driving licence and insurance' : ''}.
          </p>
          <Button type="submit" size="lg" disabled={applying.isLoading}>
            {applying.isLoading ? 'Sending…' : 'Send application'}
          </Button>
        </form>
      )}
    </div>
  );
}
