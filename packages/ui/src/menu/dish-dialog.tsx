'use client';

import type { ModifierGroup, PublicMenuItem } from '@dishpatch/contracts';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/dialog';
import { formatDelta, formatMoney } from '../lib/money';
import { cn } from '../lib/utils';
import { scheduleSummary, selectionRule } from './format';

/**
 * The item sheet a customer sees: choices, quantity and the running total. Without `onAdd` it is
 * a preview and can't add anything.
 */
export function DishDialog({
  item,
  currency,
  onClose,
  onAdd,
}: {
  item: PublicMenuItem;
  currency: string;
  onClose: () => void;
  onAdd?: (optionIds: string[], quantity: number) => void;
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
          <Button
            disabled={!onAdd || !item.availableNow || Boolean(missing)}
            title={onAdd ? undefined : 'Preview only: customers add dishes on the ordering page'}
            onClick={() => onAdd?.([...chosen], quantity)}
          >
            {missing && item.availableNow
              ? `Choose ${missing.name.toLowerCase()}`
              : `Add · ${formatMoney((item.priceMinor + extras) * quantity, currency)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
