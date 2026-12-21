'use client';

import {
  orderBody,
  type Branch,
  type Fulfillment,
  type GeoPoint,
  type PublicMenu,
  type PublicMenuItem,
} from '@dishpatch/contracts';
import {
  Bike,
  ImageIcon,
  Mail,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  User,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ChoiceCards } from '@dishpatch/ui/components/choice-cards';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FormCard, SubmitButton } from '@/components/forms/form-section';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { AddressSearch } from '@/components/maps/address-search';
import { BranchPicker } from '@/components/menu/branch-picker';
import { selectionRule } from '@dishpatch/ui/menu/format';
import { PageHeader } from '@/components/page-header';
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
import { Input } from '@dishpatch/ui/components/input';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorCode, errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { formatDelta, formatMoney } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { useGetPublicMenuQuery } from '@/store/api/catalog-api';
import { usePlaceOrderMutation } from '@/store/api/orders-api';
import { useListBranchesQuery } from '@/store/api/organization-api';

interface Line {
  key: string;
  item: PublicMenuItem;
  optionIds: string[];
  quantity: number;
  notes: string;
}

const unitPrice = (line: Pick<Line, 'item' | 'optionIds'>) =>
  line.item.priceMinor +
  line.item.modifierGroups
    .flatMap((g) => g.options)
    .filter((o) => line.optionIds.includes(o.id))
    .reduce((sum, o) => sum + o.priceDeltaMinor, 0);

/** Taking an order over the phone: pick from the branch's live menu, then who and where. */
export function PhoneOrder() {
  const { active } = useActiveOrganization();
  const org = active!;
  const branches = useListBranchesQuery(org.id);
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = org.branchId ?? picked ?? branches.data?.[0]?.id ?? null;
  const branch = branches.data?.find((b) => b.id === branchId);
  const menu = useGetPublicMenuQuery(branchId ?? '', { skip: !branchId });

  if (branches.isLoading || (branchId && menu.isLoading)) {
    return <FullPageSpinner label="Loading the menu" />;
  }
  return (
    <>
      <PageHeader
        title="Phone order"
        description="Prices, sold-out dishes and choices come from the branch’s live menu."
        actions={
          branches.data &&
          branches.data.length > 0 && (
            <BranchPicker
              branches={branches.data}
              value={branchId}
              onChange={setPicked}
              locked={Boolean(org.branchId)}
            />
          )
        }
      />
      {!branch || !menu.data ? (
        <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          {menu.isError ? errorMessage(menu.error) : 'Add a branch with a menu to take orders.'}
        </p>
      ) : (
        <OrderForm key={branch.id} branch={branch} menu={menu.data} />
      )}
    </>
  );
}

function OrderForm({ branch, menu }: { branch: Branch; menu: PublicMenu }) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [choosing, setChoosing] = useState<PublicMenuItem | null>(null);
  const [query, setQuery] = useState('');
  const [fulfillment, setFulfillment] = useState<Fulfillment>('pickup');
  const [address, setAddress] = useState({
    line1: '',
    line2: '',
    city: branch.address.city,
    postalCode: '',
    country: branch.address.country,
    instructions: '',
  });
  const [location, setLocation] = useState<GeoPoint | undefined>();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [place, placing] = usePlaceOrderMutation();
  const currency = menu.currency;

  const needle = query.trim().toLowerCase();
  const categories = useMemo(
    () =>
      menu.categories
        .map((c) => ({
          ...c,
          items: c.items.filter((i) => !needle || i.name.toLowerCase().includes(needle)),
        }))
        .filter((c) => c.items.length > 0),
    [menu.categories, needle],
  );
  const total = lines.reduce((sum, line) => sum + unitPrice(line) * line.quantity, 0);

  function add(item: PublicMenuItem, optionIds: string[] = []) {
    setLines((current) => {
      const same = current.find(
        (l) => l.item.id === item.id && l.optionIds.join() === [...optionIds].sort().join(),
      );
      if (same) return current.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...current,
        {
          key: crypto.randomUUID(),
          item,
          optionIds: [...optionIds].sort(),
          quantity: 1,
          notes: '',
        },
      ];
    });
  }
  const patch = (key: string, change: Partial<Line>) =>
    setLines((current) =>
      current.map((l) => (l.key === key ? { ...l, ...change } : l)).filter((l) => l.quantity > 0),
    );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(orderBody, {
      branchId: branch.id,
      fulfillment,
      customer: {
        name: form.get('name'),
        phone: form.get('phone'),
        email: form.get('email') || null,
      },
      deliveryAddress:
        fulfillment === 'delivery'
          ? {
              line1: address.line1,
              line2: address.line2,
              city: address.city,
              postalCode: address.postalCode,
              country: address.country,
              location,
              instructions: address.instructions,
            }
          : null,
      items: lines.map((l) => ({
        itemId: l.item.id,
        quantity: l.quantity,
        optionIds: l.optionIds,
        notes: l.notes,
      })),
      notes: form.get('notes'),
    });
    setErrors(result.errors ?? {});
    setFormError(result.errors?.items ? 'Add at least one dish.' : null);
    if (!result.data) return;
    try {
      const order = await place({ ...result.data, idempotencyKey }).unwrap();
      toast.success(`Order #${order.number} placed`, {
        description: `${formatMoney(order.totalMinor, order.currency)} · ${order.status === 'accepted' ? 'accepted automatically' : 'waiting on the board'}`,
      });
      setIdempotencyKey(crypto.randomUUID());
      router.push('/dashboard/orders');
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ADDRESS_NOT_FOUND' || code === 'OUT_OF_DELIVERY_AREA') {
        setErrors({ 'deliveryAddress.line1': errorMessage(error) });
      }
      setFormError(errorMessage(error));
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_26rem]">
      <div className="grid gap-5">
        {!menu.acceptingOrders && (
          <p className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            {branch.name} has paused orders. Resume them on the branch page to place this one.
          </p>
        )}
        {menu.acceptingOrders && !menu.openNow && (
          <p className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            {branch.name} is closed right now, so orders can’t be placed.
          </p>
        )}
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a dish"
            aria-label="Find a dish"
            className="pl-10"
          />
        </div>
        {categories.map((category) => (
          <section key={category.id} className="grid gap-3">
            <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
              {category.name}
            </h2>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {category.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.availableNow}
                  onClick={() => (item.modifierGroups.length ? setChoosing(item) : add(item))}
                  className="flex items-center gap-3 rounded-2xl border bg-card p-2.5 text-left transition-colors hover:border-primary/50 focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
                    <img
                      src={item.image.thumbUrl}
                      alt=""
                      className="size-12 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground/50">
                      <ImageIcon className="size-4" />
                    </span>
                  )}
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{item.name}</span>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {item.unavailableReason === 'sold_out'
                        ? 'Sold out'
                        : item.unavailableReason === 'not_now'
                          ? 'Not served now'
                          : formatMoney(item.priceMinor, currency)}
                    </span>
                  </span>
                  {item.availableNow && <Plus className="size-4 text-primary" />}
                </button>
              ))}
            </div>
          </section>
        ))}
        {categories.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">No dishes match.</p>
        )}
      </div>

      <form onSubmit={onSubmit} noValidate className="grid gap-4 lg:sticky lg:top-6">
        <FormCard title="Ticket" bodyClassName="gap-4">
          <FormError message={formError} />
          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Tap dishes on the left to add them.
            </p>
          ) : (
            <ul className="grid gap-3">
              {lines.map((line) => {
                const options = line.item.modifierGroups
                  .flatMap((g) => g.options)
                  .filter((o) => line.optionIds.includes(o.id));
                return (
                  <li key={line.key} className="grid gap-2 rounded-xl border p-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{line.item.name}</p>
                        {options.length > 0 && (
                          <p className="text-sm text-muted-foreground">
                            {options.map((o) => o.name).join(', ')}
                          </p>
                        )}
                      </div>
                      <span className="text-sm font-medium tabular-nums">
                        {formatMoney(unitPrice(line) * line.quantity, currency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center rounded-lg border">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="One less"
                          onClick={() => patch(line.key, { quantity: line.quantity - 1 })}
                        >
                          {line.quantity === 1 ? <Trash2 /> : <Minus />}
                        </Button>
                        <span className="w-6 text-center text-sm tabular-nums">
                          {line.quantity}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="One more"
                          onClick={() => patch(line.key, { quantity: line.quantity + 1 })}
                        >
                          <Plus />
                        </Button>
                      </div>
                      <Input
                        value={line.notes}
                        onChange={(e) => patch(line.key, { notes: e.target.value })}
                        placeholder="Note, e.g. no onions"
                        aria-label={`${line.item.name} note`}
                        className="h-8 rounded-lg text-sm"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-between border-t pt-3 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatMoney(total, currency)}</span>
          </div>
        </FormCard>

        <FormCard title="Customer" bodyClassName="gap-4">
          <Field id="order-name" label="Name" icon={User} error={errors['customer.name']}>
            <Input
              id="order-name"
              name="name"
              autoComplete="off"
              {...invalid('order-name', errors['customer.name'])}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Field id="order-phone" label="Phone" icon={Phone} error={errors['customer.phone']}>
              <Input id="order-phone" name="phone" type="tel" autoComplete="off" />
            </Field>
            <Field
              id="order-email"
              label="Email"
              optional
              icon={Mail}
              error={errors['customer.email']}
            >
              <Input
                id="order-email"
                name="email"
                type="email"
                autoComplete="off"
                {...invalid('order-email', errors['customer.email'])}
              />
            </Field>
          </div>
          <ChoiceCards
            name="fulfillment"
            columns={2}
            value={fulfillment}
            onValueChange={setFulfillment}
            options={[
              {
                value: 'pickup',
                label: 'Pickup',
                icon: ShoppingBag,
                description: 'They collect it',
              },
              {
                value: 'delivery',
                label: 'Delivery',
                icon: Bike,
                description: `Within ${branch.deliveryRadiusKm} km`,
              },
            ]}
          />
          {fulfillment === 'delivery' && (
            <div className="grid gap-3">
              <AddressSearch
                placeholder="Search the address, then press Enter"
                onSelect={(result) => {
                  setAddress((a) => ({
                    ...a,
                    line1: result.address.line1,
                    line2: result.address.line2 ?? '',
                    city: result.address.city,
                    postalCode: result.address.postalCode ?? '',
                    country: result.address.country,
                  }));
                  setLocation(result.location);
                }}
              />
              <Field
                id="order-line1"
                label="Street address"
                error={errors['deliveryAddress.line1'] ?? errors.deliveryAddress}
              >
                <Input
                  id="order-line1"
                  value={address.line1}
                  onChange={(e) => {
                    setAddress((a) => ({ ...a, line1: e.target.value }));
                    setLocation(undefined);
                  }}
                  {...invalid(
                    'order-line1',
                    errors['deliveryAddress.line1'] ?? errors.deliveryAddress,
                  )}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  aria-label="Flat, floor"
                  placeholder="Flat, floor"
                  value={address.line2}
                  onChange={(e) => setAddress((a) => ({ ...a, line2: e.target.value }))}
                />
                <Input
                  aria-label="Postcode"
                  placeholder="Postcode"
                  value={address.postalCode}
                  onChange={(e) => setAddress((a) => ({ ...a, postalCode: e.target.value }))}
                />
                <Input
                  aria-label="City"
                  placeholder="City"
                  value={address.city}
                  onChange={(e) => {
                    setAddress((a) => ({ ...a, city: e.target.value }));
                    setLocation(undefined);
                  }}
                />
                <Input
                  aria-label="Country"
                  placeholder="Country"
                  value={address.country}
                  onChange={(e) => setAddress((a) => ({ ...a, country: e.target.value }))}
                />
              </div>
              <Input
                aria-label="Instructions for the courier"
                placeholder="For the courier: door code, landmarks"
                value={address.instructions}
                onChange={(e) => setAddress((a) => ({ ...a, instructions: e.target.value }))}
              />
            </div>
          )}
          <Field id="order-notes" label="Order notes" optional>
            <Textarea id="order-notes" name="notes" rows={2} placeholder="Allergies, timing…" />
          </Field>
        </FormCard>

        <SubmitButton
          size="lg"
          pending={placing.isLoading}
          pendingLabel="Placing…"
          disabled={!menu.acceptingOrders}
          className={cn('w-full')}
        >
          Place order · {formatMoney(total, currency)}
        </SubmitButton>
      </form>

      {choosing && (
        <ChoicesDialog
          item={choosing}
          currency={currency}
          onClose={() => setChoosing(null)}
          onAdd={(optionIds) => {
            add(choosing, optionIds);
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}

function ChoicesDialog({
  item,
  currency,
  onClose,
  onAdd,
}: {
  item: PublicMenuItem;
  currency: string;
  onClose: () => void;
  onAdd: (optionIds: string[]) => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const missing = item.modifierGroups.find(
    (g) => g.options.filter((o) => chosen.includes(o.id)).length < g.minSelect,
  );
  function pick(groupId: string, optionId: string) {
    const group = item.modifierGroups.find((g) => g.id === groupId)!;
    setChosen((current) => {
      if (current.includes(optionId)) return current.filter((id) => id !== optionId);
      const inGroup = group.options.filter((o) => current.includes(o.id)).map((o) => o.id);
      if (group.maxSelect === 1)
        return [...current.filter((id) => !inGroup.includes(id)), optionId];
      return inGroup.length < group.maxSelect ? [...current, optionId] : current;
    });
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>{formatMoney(item.priceMinor, currency)}</DialogDescription>
        </DialogHeader>
        {item.modifierGroups.map((group) => (
          <fieldset key={group.id} className="grid gap-2">
            <legend className="mb-2 flex w-full items-center justify-between">
              <span className="font-medium">{group.name}</span>
              <Badge size="sm" variant={group.minSelect ? 'primary' : 'neutral'}>
                {selectionRule(group)}
              </Badge>
            </legend>
            {group.options.map((option) => (
              <label
                key={option.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 has-checked:border-primary has-checked:bg-primary/5',
                  !option.available && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type={group.maxSelect === 1 ? 'radio' : 'checkbox'}
                  name={group.id}
                  checked={chosen.includes(option.id)}
                  disabled={!option.available}
                  onChange={() => pick(group.id, option.id)}
                  className="accent-primary"
                />
                <span className="flex-1">{option.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDelta(option.priceDeltaMinor, currency)}
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        <DialogFooter>
          <Button disabled={Boolean(missing)} onClick={() => onAdd(chosen)}>
            {missing ? `Choose ${missing.name.toLowerCase()}` : 'Add to ticket'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
