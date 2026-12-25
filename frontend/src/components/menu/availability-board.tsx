'use client';

import type { BranchItemState, Catalog, MenuItem } from '@dishpatch/contracts';
import { Ban, Check, EyeOff, MoreHorizontal, Search, Tag } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field } from '@dishpatch/ui/components/field';
import { SubmitButton } from '@/components/forms/form-section';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dishpatch/ui/components/dropdown-menu';
import { Input } from '@dishpatch/ui/components/input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney, parseMoney, toAmount } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import {
  useGetMenuStatesQuery,
  useSetItemAvailabilityMutation,
  useSetItemOverrideMutation,
} from '@/store/api/catalog-api';
import { PriceInput } from './price-input';

type Until = 'end_of_day' | 'manual';
type Filter = 'all' | 'off';

/** Other devices' changes show up within this time. */
const POLL_MS = 15_000;

/**
 * One-tap "86" board for the kitchen: tap a dish to mark it sold out at this branch, tap again to
 * bring it back. Managers can also hide dishes here or give them a branch price.
 */
export function AvailabilityBoard({
  catalog,
  branchId,
  canOverride,
}: {
  catalog: Catalog;
  branchId: string;
  canOverride: boolean;
}) {
  const states = useGetMenuStatesQuery(branchId, { pollingInterval: POLL_MS });
  const [setAvailability] = useSetItemAvailabilityMutation();
  const [setOverride] = useSetItemOverrideMutation();
  const [until, setUntil] = useState<Until>('end_of_day');
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pricing, setPricing] = useState<MenuItem | null>(null);
  const currency = catalog.currency;

  const stateOf = useMemo(
    () => new Map((states.data ?? []).map((s) => [s.itemId, s])),
    [states.data],
  );
  const offHere = (item: MenuItem) => stateOf.get(item.id)?.available === false;
  const soldOut = catalog.items.filter((i) => i.available && offHere(i)).length;

  const needle = query.trim().toLowerCase();
  const sections = catalog.categories
    .filter((c) => !category || c.id === category)
    .map((c) => ({
      category: c,
      items: catalog.items
        .filter((i) => i.categoryId === c.id)
        .filter((i) => !needle || i.name.toLowerCase().includes(needle))
        .filter((i) => filter === 'all' || offHere(i) || !i.available)
        .sort((a, b) => a.position - b.position),
    }))
    .filter((s) => s.items.length > 0);

  function toggle(item: MenuItem) {
    const available = offHere(item);
    setAvailability({
      branchId,
      itemId: item.id,
      body: { available, until: !available && until === 'end_of_day' ? 'end_of_day' : null },
    })
      .unwrap()
      .then(() =>
        toast.success(
          available
            ? `${item.name} is back on`
            : `${item.name} is sold out${until === 'end_of_day' ? ' for today' : ''}`,
          { duration: 2000 },
        ),
      )
      .catch((e: unknown) => toast.error(errorMessage(e)));
  }

  function hide(item: MenuItem, hidden: boolean) {
    setOverride({ branchId, itemId: item.id, body: { hidden } })
      .unwrap()
      .then(() =>
        toast.success(hidden ? `${item.name} is hidden here` : `${item.name} is shown here again`),
      )
      .catch((e: unknown) => toast.error(errorMessage(e)));
  }

  if (catalog.items.length === 0) {
    return (
      <EmptyState
        icon={Ban}
        title="Nothing to 86 yet"
        description="Once the menu has items, staff can mark them sold out here with one tap."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a dish"
            aria-label="Find a dish"
            className="h-10 pl-10"
          />
        </div>
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All dishes' },
            { value: 'off', label: `Sold out${soldOut ? ` · ${soldOut}` : ''}` },
          ]}
        />
        <Segmented
          label="Sold out"
          className="sm:ml-auto"
          value={until}
          onChange={setUntil}
          options={[
            { value: 'end_of_day', label: 'For today' },
            { value: 'manual', label: 'Until turned on' },
          ]}
        />
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {[{ id: null, name: 'Everything' }, ...catalog.categories].map((c) => (
          <button
            key={c.id ?? 'all'}
            type="button"
            onClick={() => setCategory(c.id)}
            aria-pressed={category === c.id}
            className={cn(
              'h-8 shrink-0 rounded-lg border px-3 text-sm whitespace-nowrap transition-colors',
              category === c.id
                ? 'border-foreground bg-foreground text-background'
                : 'bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      {sections.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          {filter === 'off' ? 'Everything is available. Nice.' : 'No dishes match.'}
        </p>
      ) : (
        sections.map(({ category: c, items }) => (
          <section key={c.id} className="grid grid-cols-1 gap-3">
            <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
              {c.name}
            </h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <Tile
                  key={item.id}
                  item={item}
                  state={stateOf.get(item.id)}
                  currency={currency}
                  loading={states.isLoading}
                  onToggle={() => toggle(item)}
                  menu={
                    canOverride && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`${item.name} branch options`}
                              className="absolute top-2 right-2"
                            />
                          }
                        >
                          <MoreHorizontal />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setPricing(item)}>
                            <Tag /> Branch price…
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => hide(item, !stateOf.get(item.id)?.hidden)}
                          >
                            <EyeOff />
                            {stateOf.get(item.id)?.hidden
                              ? 'Show at this branch'
                              : 'Hide at this branch'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  }
                />
              ))}
            </div>
          </section>
        ))
      )}

      {pricing && (
        <BranchPriceDialog
          item={pricing}
          currency={currency}
          current={stateOf.get(pricing.id)?.priceMinor ?? null}
          onClose={() => setPricing(null)}
          onSave={(priceMinor) =>
            setOverride({ branchId, itemId: pricing.id, body: { priceMinor } }).unwrap()
          }
        />
      )}
    </div>
  );
}

function Tile({
  item,
  state,
  currency,
  loading,
  onToggle,
  menu,
}: {
  item: MenuItem;
  state?: BranchItemState;
  currency: string;
  loading: boolean;
  onToggle: () => void;
  menu: React.ReactNode;
}) {
  const offEverywhere = !item.available;
  const off = state?.available === false;
  const price = state?.priceMinor ?? item.priceMinor;
  const until = state?.unavailableUntil;
  const status = offEverywhere
    ? 'Off everywhere'
    : off
      ? until
        ? `Sold out · back ${backAt(until)}`
        : 'Sold out · until turned on'
      : 'Available';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        disabled={offEverywhere || loading}
        aria-pressed={off}
        aria-label={`${item.name}: ${status}. ${off ? 'Tap to turn back on' : 'Tap to mark sold out'}`}
        className={cn(
          'flex h-full min-h-28 w-full flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-[background-color,border-color,transform] active:scale-[0.98] focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
          off
            ? 'border-destructive/30 bg-destructive/6 hover:bg-destructive/10'
            : 'bg-card hover:border-input-hover',
          offEverywhere && 'cursor-not-allowed bg-muted/40 opacity-70',
          state?.hidden && 'border-dashed',
        )}
      >
        <span
          className={cn(
            'pr-6 leading-snug font-medium',
            off && 'text-muted-foreground line-through',
          )}
        >
          {item.name}
        </span>
        <span className="flex items-end justify-between gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 text-xs font-medium',
              off ? 'text-destructive' : offEverywhere ? 'text-muted-foreground' : 'text-success',
            )}
          >
            {off ? <Ban className="size-3.5" /> : !offEverywhere && <Check className="size-3.5" />}
            {status}
          </span>
          <span className="text-right text-xs text-muted-foreground tabular-nums">
            {state?.hidden && (
              <span className="mb-0.5 flex items-center justify-end gap-1">
                <EyeOff className="size-3" /> Hidden here
              </span>
            )}
            {formatMoney(price, currency)}
            {state?.priceMinor != null && ' · branch'}
          </span>
        </span>
      </button>
      {menu}
    </div>
  );
}

/** "tomorrow", or a weekday and time for later. */
function backAt(iso: string) {
  const at = new Date(iso);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (at.toDateString() === tomorrow.toDateString() || at.getTime() - Date.now() < 86_400_000) {
    return 'tomorrow';
  }
  return at.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

function Segmented<V extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string }[];
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-muted p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-8 rounded-lg px-3 text-sm whitespace-nowrap transition-colors',
              value === option.value
                ? 'bg-card font-medium text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function BranchPriceDialog({
  item,
  currency,
  current,
  onClose,
  onSave,
}: {
  item: MenuItem;
  currency: string;
  current: number | null;
  onClose: () => void;
  onSave: (priceMinor: number | null) => Promise<unknown>;
}) {
  const [value, setValue] = useState(current === null ? '' : toAmount(current, currency));
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  async function save(priceMinor: number | null) {
    setSaving(true);
    try {
      await onSave(priceMinor);
      toast.success(
        priceMinor === null ? `${item.name} uses the menu price here` : 'Branch price saved',
      );
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim()) return void save(null);
    const priceMinor = parseMoney(value, currency);
    if (priceMinor === null) return setError('Enter a price, e.g. 12.50');
    void save(priceMinor);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Branch price for {item.name}</DialogTitle>
            <DialogDescription>
              The menu price is {formatMoney(item.priceMinor, currency)}. Leave this empty to use it
              here too.
            </DialogDescription>
          </DialogHeader>
          <Field id="branch-price" label="Price at this branch" error={error}>
            <PriceInput
              id="branch-price"
              currency={currency}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={toAmount(item.priceMinor, currency)}
              autoFocus
            />
          </Field>
          <DialogFooter>
            {current !== null && (
              <Button type="button" variant="ghost" disabled={saving} onClick={() => save(null)}>
                Use menu price
              </Button>
            )}
            <SubmitButton pending={saving}>Save price</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
