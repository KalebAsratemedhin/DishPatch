'use client';

import type { ModifierGroup, PublicMenu, PublicMenuItem } from '@dishpatch/contracts';
import { Clock, ImageIcon, Minus, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { FullPageSpinner } from '@/components/full-page-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { errorMessage } from '@/lib/api-error';
import { formatDelta, formatMoney } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useGetPublicMenuQuery } from '@/store/api/catalog-api';
import { selectionRule } from './modifier-groups';
import { scheduleSummary } from './schedule-field';

/** The branch's menu exactly as a customer channel receives it (the public, cached read). */
export function MenuPreview({ branchId }: { branchId: string }) {
  const menu = useGetPublicMenuQuery(branchId, { refetchOnMountOrArgChange: true });
  const [open, setOpen] = useState<PublicMenuItem | null>(null);

  if (menu.isLoading) return <FullPageSpinner label="Loading the menu" />;
  if (!menu.data) {
    return <p className="text-sm text-destructive">{errorMessage(menu.error)}</p>;
  }
  const m = menu.data;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          What customers see right now. Sold-out dishes stay listed but can’t be ordered.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => menu.refetch()}
          disabled={menu.isFetching}
        >
          <RefreshCw className={cn(menu.isFetching && 'animate-spin')} /> Refresh
        </Button>
      </div>

      <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-[1.75rem] border bg-background shadow-[0_24px_60px_-30px_rgb(43_27_20/0.35)]">
        <header className="bg-espresso px-6 pt-8 pb-6 text-cream sm:px-8">
          <p className="text-xs tracking-[0.2em] text-cream/60 uppercase">Order from</p>
          <h2 className="mt-1 text-3xl font-semibold">{m.branchName}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <StatusChip menu={m} />
            <span className="text-cream/60">Prices in {m.currency}</span>
          </div>
        </header>

        {m.categories.length === 0 ? (
          <p className="px-8 py-16 text-center text-muted-foreground">
            Nothing on the menu here yet.
          </p>
        ) : (
          <>
            <nav className="sticky top-0 z-10 flex gap-1.5 overflow-x-auto border-b bg-background/95 px-6 py-3 [scrollbar-width:none] sm:px-8">
              {m.categories.map((c) => (
                <a
                  key={c.id}
                  href={`#preview-${c.id}`}
                  className="h-8 shrink-0 rounded-lg px-3 text-sm leading-8 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {c.name}
                </a>
              ))}
            </nav>
            <div className="grid gap-10 px-6 py-8 sm:px-8">
              {m.categories.map((c) => (
                <section key={c.id} id={`preview-${c.id}`} className="scroll-mt-16">
                  <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="text-xl font-semibold">{c.name}</h3>
                    {c.schedule && (
                      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                        <Clock className="size-3.5" /> {scheduleSummary(c.schedule)}
                      </span>
                    )}
                    {c.description && (
                      <p className="w-full text-sm text-muted-foreground">{c.description}</p>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {c.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setOpen(item)}
                        className={cn(
                          'flex gap-4 rounded-2xl border bg-card p-3 text-left transition-colors hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
                          !item.availableNow && 'opacity-60',
                        )}
                      >
                        <span className="min-w-0 flex-1 py-1 pl-1">
                          <span className="block font-medium">{item.name}</span>
                          {item.description && (
                            <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">
                              {item.description}
                            </span>
                          )}
                          <span className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold tabular-nums">
                              {formatMoney(item.priceMinor, m.currency)}
                            </span>
                            {item.unavailableReason === 'sold_out' && (
                              <Badge size="sm" variant="destructive">
                                Sold out
                              </Badge>
                            )}
                            {item.unavailableReason === 'not_now' && (
                              <Badge size="sm">
                                {item.schedule ? scheduleSummary(item.schedule) : 'Not now'}
                              </Badge>
                            )}
                          </span>
                        </span>
                        {item.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
                          <img
                            src={item.image.thumbUrl}
                            alt=""
                            className="size-24 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <span className="flex size-24 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground/50">
                            <ImageIcon className="size-5" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>

      {open && <ItemPreview item={open} currency={m.currency} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StatusChip({ menu }: { menu: PublicMenu }) {
  const [label, tone] = !menu.acceptingOrders
    ? ['Not taking orders', 'bg-saffron/20 text-saffron']
    : menu.openNow
      ? ['Open now', 'bg-success/20 text-[#8fe0b0]']
      : ['Closed now', 'bg-cream/10 text-cream/80'];
  return <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', tone)}>{label}</span>;
}

/** The item sheet a customer would see: choices, quantity and the running total. */
function ItemPreview({
  item,
  currency,
  onClose,
}: {
  item: PublicMenuItem;
  currency: string;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [quantity, setQuantity] = useState(1);

  function pick(group: ModifierGroup, optionId: string) {
    setChosen((current) => {
      const next = new Set(current);
      const inGroup = group.options.filter((o) => next.has(o.id));
      if (next.has(optionId)) next.delete(optionId);
      else if (group.maxSelect === 1) {
        inGroup.forEach((o) => next.delete(o.id));
        next.add(optionId);
      } else if (inGroup.length < group.maxSelect) next.add(optionId);
      return next;
    });
  }

  const extras = item.modifierGroups
    .flatMap((g) => g.options)
    .filter((o) => chosen.has(o.id))
    .reduce((sum, o) => sum + o.priceDeltaMinor, 0);
  const missing = item.modifierGroups.find(
    (g) => g.options.filter((o) => chosen.has(o.id)).length < g.minSelect,
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        {item.image && (
          // eslint-disable-next-line @next/next/no-img-element -- Cloudinary resizes it
          <img
            src={item.image.url}
            alt=""
            className="-mx-6 -mt-6 aspect-[4/3] w-[calc(100%+3rem)] max-w-none object-cover"
          />
        )}
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          {item.description && <DialogDescription>{item.description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-5">
          {item.modifierGroups.map((group) => (
            <fieldset key={group.id} className="grid gap-2">
              <legend className="mb-2 flex w-full items-center justify-between gap-2">
                <span className="font-medium">{group.name}</span>
                <Badge size="sm" variant={group.minSelect > 0 ? 'primary' : 'neutral'}>
                  {selectionRule(group)}
                </Badge>
              </legend>
              {group.options.map((option) => (
                <label
                  key={option.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm has-checked:border-primary has-checked:bg-primary/5',
                    !option.available && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <input
                    type={group.maxSelect === 1 ? 'radio' : 'checkbox'}
                    name={group.id}
                    checked={chosen.has(option.id)}
                    disabled={!option.available}
                    onChange={() => pick(group, option.id)}
                    className="accent-primary"
                  />
                  <span className="flex-1">
                    {option.name}
                    {!option.available && ' · sold out'}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {formatDelta(option.priceDeltaMinor, currency)}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
          {!item.availableNow && (
            <p className="rounded-xl bg-muted/60 px-3.5 py-2.5 text-sm text-muted-foreground">
              {item.unavailableReason === 'sold_out'
                ? 'Sold out right now.'
                : `Served ${item.schedule ? scheduleSummary(item.schedule) : 'at other times'}.`}
            </p>
          )}
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-xl border p-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="One less"
              disabled={quantity === 1}
              onClick={() => setQuantity((q) => q - 1)}
            >
              <Minus />
            </Button>
            <span className="w-6 text-center tabular-nums">{quantity}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="One more"
              onClick={() => setQuantity((q) => q + 1)}
            >
              <Plus />
            </Button>
          </div>
          <Button disabled title="Preview only: ordering arrives with the order board">
            {missing && item.availableNow
              ? `Choose ${missing.name.toLowerCase()}`
              : `Add · ${formatMoney((item.priceMinor + extras) * quantity, currency)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
