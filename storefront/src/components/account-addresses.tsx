'use client';

import {
  customerAddressBody,
  MAX_CUSTOMER_ADDRESSES,
  type CustomerAddress,
  type CustomerAddressBody,
  type GeoPoint,
} from '@dishpatch/contracts';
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
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { Briefcase, Home, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { AddressMap } from './address-map';
import {
  useAddAddressMutation,
  useAddressesQuery,
  useRemoveAddressMutation,
  useUpdateAddressMutation,
} from '@/store';

const iconFor = (label: string) =>
  /home|house|flat/i.test(label) ? Home : /work|office/i.test(label) ? Briefcase : MapPin;

/** Saved delivery addresses: checkout offers them, the default first. */
export function Addresses() {
  const addresses = useAddressesQuery();
  const [editing, setEditing] = useState<CustomerAddress | 'new' | null>(null);
  const [update] = useUpdateAddressMutation();
  const [remove] = useRemoveAddressMutation();
  const list = addresses.data ?? [];
  const full = list.length >= MAX_CUSTOMER_ADDRESSES;

  const body = (a: CustomerAddress): CustomerAddressBody => ({
    label: a.label,
    line1: a.line1,
    line2: a.line2,
    city: a.city,
    postalCode: a.postalCode,
    country: a.country,
    instructions: a.instructions,
    location: a.location,
  });

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-2xl font-semibold">Delivery addresses</h2>
          <p className="text-sm text-muted-foreground">
            Pick one at checkout instead of typing it again.
          </p>
        </div>
        <Button onClick={() => setEditing('new')} disabled={full}>
          <Plus /> Add address
        </Button>
      </div>

      {addresses.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
        </div>
      ) : addresses.isError ? (
        <p className="text-destructive">{errorMessage(addresses.error)}</p>
      ) : list.length === 0 ? (
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="grid justify-items-center gap-2 rounded-[1.5rem] border border-dashed px-6 py-14 text-center hover:border-input-hover"
        >
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <MapPin className="size-6" />
          </span>
          <span className="mt-2 font-heading text-xl font-semibold">No saved addresses</span>
          <span className="text-sm text-muted-foreground">
            Add your home or work address to check out faster.
          </span>
        </button>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((a) => {
            const Icon = iconFor(a.label);
            return (
              <li key={a.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-muted">
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{a.label}</span>
                  {a.isDefault && (
                    <Badge size="sm" variant="primary">
                      Default
                    </Badge>
                  )}
                </div>
                <address className="text-sm leading-relaxed text-muted-foreground not-italic">
                  {a.line1}
                  {a.line2 && `, ${a.line2}`}
                  <br />
                  {[a.postalCode, a.city].filter(Boolean).join(' ')}, {a.country}
                  {a.instructions && (
                    <>
                      <br />
                      <span className="text-foreground/80">“{a.instructions}”</span>
                    </>
                  )}
                </address>
                <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>
                    <Pencil /> Edit
                  </Button>
                  {!a.isDefault && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void update({ ...body(a), id: a.id, isDefault: true })
                          .unwrap()
                          .catch((e: unknown) => toast.error(errorMessage(e)))
                      }
                    >
                      <Star /> Make default
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto text-destructive hover:text-destructive"
                    onClick={() =>
                      void remove(a.id)
                        .unwrap()
                        .then(() => toast.success(`Removed ${a.label}`))
                        .catch((e: unknown) => toast.error(errorMessage(e)))
                    }
                  >
                    <Trash2 /> Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {full && (
        <p className="text-sm text-muted-foreground">
          You can save up to {MAX_CUSTOMER_ADDRESSES} addresses. Remove one to add another.
        </p>
      )}

      {editing && (
        <AddressDialog
          address={editing === 'new' ? null : editing}
          first={list.length === 0}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function AddressDialog({
  address,
  first,
  onClose,
}: {
  address: CustomerAddress | null;
  first: boolean;
  onClose: () => void;
}) {
  const [add, adding] = useAddAddressMutation();
  const [update, updating] = useUpdateAddressMutation();
  const [form, setForm] = useState({
    label: address?.label ?? (first ? 'Home' : ''),
    line1: address?.line1 ?? '',
    line2: address?.line2 ?? '',
    postalCode: address?.postalCode ?? '',
    city: address?.city ?? '',
    country: address?.country ?? '',
    instructions: address?.instructions ?? '',
  });
  // The pin: where couriers go. Without one, the address is looked up when an order is placed.
  const [location, setLocation] = useState<GeoPoint | null>(address?.location ?? null);
  const [isDefault, setIsDefault] = useState(address?.isDefault ?? first);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(customerAddressBody, { ...form, location, isDefault });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      if (address) await update({ ...result.data, id: address.id }).unwrap();
      else await add(result.data).unwrap();
      toast.success(address ? 'Address updated' : 'Address saved');
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const pending = adding.isLoading || updating.isLoading;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl">
            {address ? 'Edit address' : 'Add an address'}
          </DialogTitle>
          <DialogDescription>Where couriers should bring your order.</DialogDescription>
        </DialogHeader>
        <form id="address-form" onSubmit={onSubmit} noValidate className="grid gap-3">
          <FormError message={formError} />
          <Field id="ad-label" label="Name" error={errors.label} hint="Home, Work, Mum’s…">
            <Input
              id="ad-label"
              value={form.label}
              maxLength={40}
              onChange={set('label')}
              {...invalid('ad-label', errors.label)}
            />
          </Field>
          <AddressMap
            point={location}
            onPoint={setLocation}
            onAddress={(found) =>
              setForm((f) => ({
                ...f,
                line1: found.line1,
                postalCode: found.postalCode ?? '',
                city: found.city,
                country: found.country,
              }))
            }
            streetEmpty={form.line1.trim() === ''}
          />
          <Field id="ad-line1" label="Street address" error={errors.line1}>
            <Input
              id="ad-line1"
              autoComplete="address-line1"
              value={form.line1}
              onChange={set('line1')}
              {...invalid('ad-line1', errors.line1)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="ad-line2" label="Flat, floor" optional>
              <Input
                id="ad-line2"
                autoComplete="address-line2"
                value={form.line2}
                onChange={set('line2')}
              />
            </Field>
            <Field id="ad-postcode" label="Postcode" optional>
              <Input
                id="ad-postcode"
                autoComplete="postal-code"
                value={form.postalCode}
                onChange={set('postalCode')}
              />
            </Field>
            <Field id="ad-city" label="City" error={errors.city}>
              <Input
                id="ad-city"
                autoComplete="address-level2"
                value={form.city}
                onChange={set('city')}
                {...invalid('ad-city', errors.city)}
              />
            </Field>
            <Field id="ad-country" label="Country" error={errors.country}>
              <Input
                id="ad-country"
                autoComplete="country-name"
                value={form.country}
                onChange={set('country')}
                {...invalid('ad-country', errors.country)}
              />
            </Field>
          </div>
          <Field id="ad-instructions" label="For the courier" optional>
            <Input
              id="ad-instructions"
              placeholder="Door code, landmarks"
              value={form.instructions}
              onChange={set('instructions')}
            />
          </Field>
          {!address?.isDefault && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              Use this address first at checkout
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="address-form" disabled={pending}>
            {pending ? 'Saving…' : 'Save address'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
