'use client';

import { MOTORISED, updateCourierProfileBody } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Input } from '@dishpatch/ui/components/input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { Phone, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { STATUS_LABELS, STATUS_TONES, VEHICLE_LABELS } from '@/lib/workforce';
import { useUpdateMyCourierMutation } from '@/store/api/logistics-api';
import { DocumentsList } from './documents';
import { useCourier } from './use-courier';

/** The courier's details, vehicle, rating and documents. */
export function CourierProfile() {
  const router = useRouter();
  const me = useCourier();
  useEffect(() => {
    if (me.none) router.replace('/courier/apply');
  }, [me.none, router]);
  if (!me.courier) return <FullPageSpinner />;
  const courier = me.courier;

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-4">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary font-heading text-xl font-semibold text-primary-foreground">
          {courier.name
            .split(/\s+/)
            .map((p) => p[0])
            .slice(0, 2)
            .join('')
            .toUpperCase()}
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl font-semibold">{courier.name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge size="sm" variant={STATUS_TONES[courier.status]}>
              {STATUS_LABELS[courier.status]}
            </Badge>
            {courier.zone.name} · {VEHICLE_LABELS[courier.vehicle]}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start lg:gap-8">
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">Rating</p>
              <p className="mt-1 flex items-center gap-1.5 font-heading text-2xl font-semibold">
                <Star className="size-5 fill-saffron text-saffron" />
                {courier.rating ? courier.rating.average.toFixed(1) : '–'}
              </p>
              <p className="text-xs text-muted-foreground">
                {courier.rating
                  ? `${courier.rating.count} deliveries rated`
                  : 'After your first deliveries'}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">Riding since</p>
              <p className="mt-1 font-heading text-2xl font-semibold">
                {courier.activatedAt
                  ? new Date(courier.activatedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      year: 'numeric',
                    })
                  : '–'}
              </p>
            </div>
          </div>

          <Details />
        </div>

        <section className="grid gap-3">
          <h2 className="font-heading text-xl font-semibold">Documents</h2>
          <DocumentsList courier={courier} />
        </section>
      </div>
    </div>
  );
}

function Details() {
  const { courier } = useCourier();
  const [update, updating] = useUpdateMyCourierMutation();
  const [phone, setPhone] = useState(courier!.phone);
  const [plate, setPlate] = useState(courier!.vehiclePlate ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const dirty = phone !== courier!.phone || plate !== (courier!.vehiclePlate ?? '');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(updateCourierProfileBody, { phone, vehiclePlate: plate });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await update(result.data).unwrap();
      toast.success('Saved');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-3xl border bg-card p-5">
      <h2 className="font-heading text-xl font-semibold">Your details</h2>
      <FormError message={formError} />
      <Field id="cp-phone" label="Phone" icon={Phone} error={errors.phone}>
        <Input
          id="cp-phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          {...invalid('cp-phone', errors.phone)}
        />
      </Field>
      {MOTORISED.includes(courier!.vehicle) && (
        <Field id="cp-plate" label="Plate number" error={errors.vehiclePlate}>
          <Input id="cp-plate" value={plate} onChange={(e) => setPlate(e.target.value)} />
        </Field>
      )}
      <p className="text-xs text-muted-foreground">
        To change your area or vehicle, contact the Dishpatch team: it needs new checks.
      </p>
      <Button type="submit" className="justify-self-start" disabled={!dirty || updating.isLoading}>
        {updating.isLoading ? 'Saving…' : 'Save'}
      </Button>
    </form>
  );
}
