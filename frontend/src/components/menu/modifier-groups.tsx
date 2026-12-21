'use client';

import { modifierGroupBody, type Catalog, type ModifierGroup } from '@dishpatch/contracts';
import { Layers, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/empty-state';
import { Field, FieldError, FormError, invalid } from '@/components/forms/field';
import { SubmitButton } from '@/components/forms/form-section';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { errorMessage } from '@/lib/api-error';
import { validate, type FieldErrors } from '@/lib/form';
import { formatDelta, parseMoney, toAmount } from '@/lib/money';
import { cn } from '@/lib/utils';
import {
  useCreateModifierGroupMutation,
  useDeleteModifierGroupMutation,
  useReplaceModifierGroupMutation,
} from '@/store/api/catalog-api';
import { PriceInput } from './price-input';

/** "Pick 1", "Pick up to 3", "Pick 1–2", "Optional". */
export function selectionRule(group: Pick<ModifierGroup, 'minSelect' | 'maxSelect'>) {
  const { minSelect: min, maxSelect: max } = group;
  if (min === max) return `Pick ${min}`;
  if (min === 0) return max === 1 ? 'Optional, pick 1' : `Optional, up to ${max}`;
  return `Pick ${min}–${max}`;
}

/** Reusable choice groups (sizes, extras, sauces) that items opt into. */
export function ModifierGroups({ catalog, canEdit }: { catalog: Catalog; canEdit: boolean }) {
  const [editing, setEditing] = useState<ModifierGroup | 'new' | null>(null);
  const [remove] = useDeleteModifierGroupMutation();
  const usage = (id: string) => catalog.items.filter((i) => i.modifierGroupIds.includes(id)).length;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          Choice groups are shared: edit “Size” once and every item that uses it changes.
        </p>
        {canEdit && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> New group
          </Button>
        )}
      </div>

      {catalog.modifierGroups.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No choice groups yet"
          description="Add sizes, extras or sauces once, then attach them to any item."
          action={
            canEdit && (
              <Button onClick={() => setEditing('new')}>
                <Plus /> New group
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {catalog.modifierGroups.map((group) => (
            <div
              key={group.id}
              className="flex flex-col rounded-[1.25rem] border bg-card p-5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold">{group.name}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {selectionRule(group)} · used by {usage(group.id)} item
                    {usage(group.id) === 1 ? '' : 's'}
                  </p>
                </div>
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="icon-sm" aria-label="Group actions" />}
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setEditing(group)}>
                        <Pencil /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => {
                          const n = usage(group.id);
                          const note = n
                            ? ` It will be removed from ${n} item${n === 1 ? '' : 's'}.`
                            : '';
                          if (!window.confirm(`Delete ${group.name}?${note}`)) return;
                          remove(group.id)
                            .unwrap()
                            .then(() => toast.success(`${group.name} deleted`))
                            .catch((e: unknown) => toast.error(errorMessage(e)));
                        }}
                      >
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <ul className="mt-4 grid gap-1.5 text-sm">
                {group.options.map((option) => (
                  <li key={option.id} className="flex items-center justify-between gap-3">
                    <span className={cn(!option.available && 'text-muted-foreground line-through')}>
                      {option.name}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDelta(option.priceDeltaMinor, catalog.currency) || 'Included'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <ModifierGroupDialog
          currency={catalog.currency}
          group={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

interface OptionRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  available: boolean;
}

let nextKey = 0;
const newRow = (): OptionRow => ({ key: `new-${nextKey++}`, name: '', price: '', available: true });

function ModifierGroupDialog({
  currency,
  group,
  onClose,
}: {
  currency: string;
  group?: ModifierGroup;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<OptionRow[]>(
    group
      ? group.options.map((o) => ({
          key: o.id,
          id: o.id,
          name: o.name,
          price: o.priceDeltaMinor ? toAmount(o.priceDeltaMinor, currency) : '',
          available: o.available,
        }))
      : [newRow(), newRow()],
  );
  const [required, setRequired] = useState(group ? group.minSelect > 0 : true);
  const [max, setMax] = useState(group?.maxSelect ?? 1);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [create, creating] = useCreateModifierGroupMutation();
  const [replace, replacing] = useReplaceModifierGroupMutation();

  const patch = (key: string, change: Partial<OptionRow>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...change } : r)));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const filled = rows.filter((r) => r.name.trim() || r.price.trim());
    const result = validate(modifierGroupBody, {
      name: form.get('name'),
      minSelect: required ? 1 : 0,
      maxSelect: max,
      options: filled.map((r) => ({
        id: r.id,
        name: r.name,
        priceDeltaMinor: r.price.trim() ? (parseMoney(r.price, currency) ?? Number.NaN) : 0,
        available: r.available,
      })),
    });
    setErrors(result.errors ?? {});
    if (!result.data) return;
    try {
      if (group) await replace({ id: group.id, body: result.data }).unwrap();
      else await create(result.data).unwrap();
      toast.success(group ? 'Group saved' : `${result.data.name} added`);
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const optionError = Object.entries(errors).find(([key]) => key.startsWith('options'))?.[1];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{group ? `Edit ${group.name}` : 'New choice group'}</DialogTitle>
            <DialogDescription>
              Prices are added to the item’s price. Leave blank for no extra charge.
            </DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <Field id="group-name" label="Name" error={errors.name}>
            <Input
              id="group-name"
              name="name"
              defaultValue={group?.name}
              placeholder="e.g. Size, Extras, Sauce"
              autoFocus
              {...invalid('group-name', errors.name)}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3.5">
              <span className="grid">
                <span className="text-sm font-medium">Required</span>
                <span className="text-xs text-muted-foreground">Customers must choose</span>
              </span>
              <Switch checked={required} onCheckedChange={setRequired} />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-2xl border p-3.5">
              <span className="grid">
                <span className="text-sm font-medium">Up to</span>
                <span className="text-xs text-muted-foreground">choices per item</span>
              </span>
              <Input
                type="number"
                min={1}
                max={20}
                value={max}
                onChange={(e) => setMax(Math.max(1, Number(e.target.value) || 1))}
                className="h-9 w-20 text-center"
                aria-label="Most choices"
              />
            </label>
          </div>
          {errors.minSelect && <FieldError>{errors.minSelect}</FieldError>}

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Options</legend>
            <ul className="grid gap-2">
              {rows.map((row, index) => (
                <li
                  key={row.key}
                  className="grid grid-cols-[1fr_8rem_auto_auto] items-center gap-2"
                >
                  <Input
                    value={row.name}
                    onChange={(e) => patch(row.key, { name: e.target.value })}
                    placeholder={index === 0 ? 'e.g. Large' : 'Option'}
                    aria-label={`Option ${index + 1} name`}
                    className="h-10"
                  />
                  <PriceInput
                    currency={currency}
                    value={row.price}
                    onChange={(e) => patch(row.key, { price: e.target.value })}
                    placeholder="0"
                    aria-label={`Option ${index + 1} extra price`}
                    className="h-10"
                  />
                  <Switch
                    checked={row.available}
                    onCheckedChange={(available) => patch(row.key, { available })}
                    aria-label={`Option ${index + 1} available`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove option ${index + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((current) => [...current, newRow()])}
              >
                <Plus /> Add option
              </Button>
              <span className="text-xs text-muted-foreground">Switch off to mark sold out</span>
            </div>
            {optionError && <FieldError>{optionError}</FieldError>}
          </fieldset>

          <DialogFooter>
            <SubmitButton pending={creating.isLoading || replacing.isLoading}>
              {group ? 'Save group' : 'Add group'}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
