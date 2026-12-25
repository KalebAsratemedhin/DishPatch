'use client';

import {
  branchBody,
  updateBranchBody,
  type Address,
  type Branch,
  type BranchBody,
  type GeocodeResult,
  type GeoPoint,
  type UpdateBranchBody,
} from '@dishpatch/contracts';
import { LocateFixed, MapPin, Phone, Store, type LucideIcon } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Field, FieldError, FormError, invalid } from '@dishpatch/ui/components/field';
import { FormCard, SaveBar, SubmitButton } from '@/components/forms/form-section';
import { AddressSearch } from '@/components/maps/address-search';
import { LocationMap } from '@dishpatch/ui/components/location-map';
import { Button } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { SearchSelect } from '@dishpatch/ui/components/search-select';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useLazyReverseGeocodeQuery } from '@/store/api/geocoding-api';

interface Values {
  name: string;
  line1: string;
  line2: string;
  city: string;
  postalCode: string;
  country: string;
  phone: string;
  deliveryRadiusKm: number;
  timezone: string;
}

function initialValues(branch?: Branch): Values {
  return {
    name: branch?.name ?? '',
    line1: branch?.address.line1 ?? '',
    line2: branch?.address.line2 ?? '',
    city: branch?.address.city ?? '',
    postalCode: branch?.address.postalCode ?? '',
    country: branch?.address.country ?? '',
    phone: branch?.phone ?? '',
    deliveryRadiusKm: branch?.deliveryRadiusKm ?? 3,
    timezone: branch?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

const addressValues = (address: Address) => ({
  line1: address.line1,
  line2: address.line2 ?? '',
  city: address.city,
  postalCode: address.postalCode ?? '',
  country: address.country,
});

type Props = {
  submitLabel: string;
  secondary?: ReactNode;
} & (
  | { mode: 'create'; branch?: undefined; onSubmit: (body: BranchBody) => Promise<unknown> }
  | { mode: 'edit'; branch: Branch; onSubmit: (body: UpdateBranchBody) => Promise<unknown> }
);

/**
 * A branch's name, place on the map, address, delivery radius and time zone. Find the address by
 * search, or click the map; the pin can be dragged to the exact door couriers should use.
 */
export function BranchForm(props: Props) {
  const [values, setValues] = useState(() => initialValues(props.branch));
  const [position, setPosition] = useState<GeoPoint | null>(props.branch?.location ?? null);
  const [initial] = useState(() =>
    JSON.stringify({
      values: initialValues(props.branch),
      position: props.branch?.location ?? null,
    }),
  );
  const dirty = JSON.stringify({ values, position }) !== initial;
  const [focusKey, setFocusKey] = useState<number>();
  /** The address found at a pin the user moved, offered rather than forced on them. */
  const [suggestion, setSuggestion] = useState<GeocodeResult | null>(null);
  const [locating, setLocating] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reverse] = useLazyReverseGeocodeQuery();
  const lookupTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const timezones = useMemo(
    () =>
      Intl.supportedValuesOf('timeZone').map((tz) => ({
        value: tz,
        label: tz.replaceAll('_', ' '),
      })),
    [],
  );

  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  });
  useEffect(() => () => clearTimeout(lookupTimer.current), []);

  const set = (key: keyof Values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  /** Clears the "place your kitchen on the map" error. */
  const clearLocationError = () =>
    setErrors((current) => {
      const next = { ...current };
      delete next.location;
      return next;
    });

  function applyAddress(address: Address) {
    setValues((v) => ({ ...v, ...addressValues(address) }));
    setSuggestion(null);
    clearLocationError();
  }

  function onSearchResult(result: GeocodeResult) {
    setPosition(result.location);
    setFocusKey((k) => (k ?? 0) + 1);
    applyAddress(result.address);
  }

  /** A click or drag on the map: look up what is there (shortly after the last move). */
  function onPick(point: GeoPoint) {
    setPosition(point);
    clearLocationError();
    clearTimeout(lookupTimer.current);
    lookupTimer.current = setTimeout(async () => {
      const found = await reverse(point, true)
        .unwrap()
        .catch(() => null);
      if (!found) return setSuggestion(null);
      // Fill an empty address; otherwise offer the new one.
      const current = valuesRef.current;
      if (!current.line1 && !current.city) applyAddress(found.address);
      else setSuggestion(found);
    }, 500);
  }

  function useMyLocation() {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        onPick({ lat: coords.latitude, lng: coords.longitude });
        setFocusKey((k) => (k ?? 0) + 1);
      },
      () => {
        setLocating(false);
        setFormError('We couldn’t get your location. Search for the address instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const raw = {
      name: values.name,
      address: {
        line1: values.line1,
        line2: values.line2,
        city: values.city,
        postalCode: values.postalCode,
        country: values.country,
      },
      phone: values.phone,
      deliveryRadiusKm: Number(values.deliveryRadiusKm),
      timezone: values.timezone,
      ...(position && { location: position }),
    };
    const result = validate(props.mode === 'create' ? branchBody : updateBranchBody, raw);
    const fieldErrors = { ...(result.errors ?? {}) };
    if (!position)
      fieldErrors.location = 'Place your kitchen on the map: search, or click the map.';
    setErrors(fieldErrors);
    setFormError(null);
    if (Object.keys(fieldErrors).length > 0) return;

    setSubmitting(true);
    try {
      // The pin is sent with the address, so the server doesn't geocode it again.
      await (props.mode === 'create'
        ? props.onSubmit(raw as BranchBody)
        : props.onSubmit(raw as UpdateBranchBody));
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  const field = (
    key: keyof Values,
    label: string,
    {
      path = key,
      optional,
      icon,
      ...extra
    }: { path?: string; optional?: boolean; icon?: LucideIcon } & ComponentProps<'input'> = {},
  ) => (
    <Field id={key} label={label} optional={optional} icon={icon} error={errors[path]}>
      <Input
        id={key}
        value={values[key]}
        onChange={set(key)}
        {...invalid(key, errors[path])}
        {...extra}
      />
    </Field>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6">
      <FormError message={formError} />

      <FormCard
        title="Location"
        description="Find the kitchen, then drag the pin to the door couriers should collect from."
        bodyClassName="grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
      >
        {/* Left: what and where. grid-cols-1 keeps long addresses from widening the column. */}
        <div className="grid grid-cols-1 content-start gap-5">
          {field('name', 'Branch name', { icon: Store, placeholder: 'e.g. Soho' })}

          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">Find your kitchen</span>
              <button
                type="button"
                onClick={useMyLocation}
                disabled={locating}
                className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-primary disabled:opacity-60"
              >
                <LocateFixed className="size-3.5" />
                {locating ? 'Locating…' : 'Use my location'}
              </button>
            </div>
            <AddressSearch onSelect={onSearchResult} />
          </div>

          {suggestion && (
            <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm animate-in fade-in slide-in-from-top-1">
              <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="grid min-w-0 flex-1 gap-2">
                <div>
                  <p className="font-medium">Pin moved. The address there is:</p>
                  <p className="break-words text-muted-foreground">{suggestion.label}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button type="button" size="xs" onClick={() => applyAddress(suggestion.address)}>
                    Use it
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setSuggestion(null)}
                  >
                    Keep mine
                  </Button>
                </div>
              </div>
            </div>
          )}

          <fieldset className="grid gap-4 rounded-2xl bg-muted/35 p-4">
            <legend className="float-left mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Address
            </legend>
            {field('line1', 'Street address', {
              path: 'address.line1',
              autoComplete: 'address-line1',
            })}
            {field('line2', 'Floor, unit or entrance', {
              path: 'address.line2',
              optional: true,
              autoComplete: 'address-line2',
            })}
            <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
              {field('city', 'City', { path: 'address.city', autoComplete: 'address-level2' })}
              {field('postalCode', 'Postal code', {
                path: 'address.postalCode',
                autoComplete: 'postal-code',
              })}
            </div>
            {field('country', 'Country', { path: 'address.country', autoComplete: 'country-name' })}
          </fieldset>
        </div>

        {/* Right: the map */}
        <div className="grid content-start gap-3 lg:sticky lg:top-6">
          <div className="relative">
            <LocationMap
              position={position}
              radiusKm={Number(values.deliveryRadiusKm)}
              focusKey={focusKey}
              onPick={onPick}
              className="h-80 w-full ring-1 ring-border sm:h-96 lg:h-[30rem]"
            />
            {!position && (
              <div className="pointer-events-none absolute inset-x-4 top-4 z-[500] rounded-xl bg-card px-3 py-2 text-sm shadow-sm">
                Search above, or click the map where your kitchen is.
              </div>
            )}
          </div>
          {errors.location ? (
            <FieldError>{errors.location}</FieldError>
          ) : (
            <p className="text-sm text-muted-foreground">
              The dashed circle is your delivery area.
            </p>
          )}

          <div className="grid gap-3 rounded-2xl border bg-input-bg p-4">
            <div className="flex items-baseline justify-between">
              <label htmlFor="deliveryRadiusKm" className="text-sm font-medium">
                Delivery radius
              </label>
              <span className="font-heading text-2xl font-semibold text-primary tabular-nums">
                {values.deliveryRadiusKm} km
              </span>
            </div>
            <input
              id="deliveryRadiusKm"
              type="range"
              min={0.5}
              max={15}
              step={0.5}
              value={values.deliveryRadiusKm}
              onChange={(e) =>
                setValues((v) => ({ ...v, deliveryRadiusKm: Number(e.target.value) }))
              }
              className="w-full cursor-pointer accent-primary"
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>0.5 km</span>
              <span>15 km</span>
            </div>
          </div>
        </div>
      </FormCard>

      <FormCard
        title="Contact & time zone"
        description="Couriers call this number if a pickup needs help. Opening hours use the time zone."
        bodyClassName="sm:grid-cols-2"
      >
        {field('phone', 'Branch phone', {
          optional: true,
          icon: Phone,
          type: 'tel',
          autoComplete: 'tel',
        })}
        <Field id="timezone" label="Time zone" error={errors.timezone}>
          <SearchSelect
            id="timezone"
            options={timezones}
            value={values.timezone}
            onValueChange={(timezone) => setValues((v) => ({ ...v, timezone }))}
            placeholder="Search for a city, e.g. London"
            emptyMessage="No time zone matches that."
            {...invalid('timezone', errors.timezone)}
          />
        </Field>
      </FormCard>

      <SaveBar
        dirty={props.mode === 'edit' ? dirty : undefined}
        note={props.mode === 'create' ? 'You’ll set opening hours next.' : undefined}
      >
        {props.secondary}
        <SubmitButton pending={submitting} disabled={props.mode === 'edit' && !dirty}>
          {props.submitLabel}
        </SubmitButton>
      </SaveBar>
    </form>
  );
}
