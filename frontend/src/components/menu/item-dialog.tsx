'use client';

import { itemBody, type Catalog, type MenuItem, type ServiceHours } from '@dishpatch/contracts';
import { Clock, Layers, Tag } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { SubmitButton } from '@/components/forms/form-section';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Input } from '@dishpatch/ui/components/input';
import { Select } from '@dishpatch/ui/components/select';
import { Switch } from '@dishpatch/ui/components/switch';
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { formatDelta, parseMoney, toAmount } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { useCreateItemMutation, useUpdateItemMutation } from '@/store/api/catalog-api';
import { ImageUpload, type ImageValue } from './image-upload';
import { PriceInput } from './price-input';
import { ScheduleField } from './schedule-field';

/** Adds an item (to `categoryId`), or edits `item`. Mount it only while open. */
export function ItemDialog({
  catalog,
  item,
  categoryId,
  onClose,
}: {
  catalog: Catalog;
  item?: MenuItem;
  categoryId?: string;
  onClose: () => void;
}) {
  const currency = catalog.currency;
  const [category, setCategory] = useState(item?.categoryId ?? categoryId ?? null);
  const [price, setPrice] = useState(item ? toAmount(item.priceMinor, currency) : '');
  const [available, setAvailable] = useState(item?.available ?? true);
  const [groups, setGroups] = useState<string[]>(item?.modifierGroupIds ?? []);
  const [schedule, setSchedule] = useState<ServiceHours | null>(item?.schedule ?? null);
  const [image, setImage] = useState<ImageValue | null>(
    item?.image ? { publicId: item.image.publicId, previewUrl: item.image.thumbUrl } : null,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [create, creating] = useCreateItemMutation();
  const [update, updating] = useUpdateItemMutation();

  const toggleGroup = (id: string) =>
    setGroups((current) =>
      current.includes(id) ? current.filter((g) => g !== id) : [...current, id],
    );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const priceMinor = parseMoney(price, currency);
    const result = validate(itemBody, {
      categoryId: category,
      name: form.get('name'),
      description: form.get('description'),
      priceMinor: priceMinor ?? Number.NaN,
      prepTimeMinutes: Number(form.get('prepTimeMinutes') || 0),
      available,
      schedule,
      modifierGroupIds: groups,
      imagePublicId: image?.publicId ?? null,
    });
    const fieldErrors = { ...(result.errors ?? {}) };
    if (priceMinor === null) fieldErrors.priceMinor = 'Enter a price, e.g. 12.50';
    if (fieldErrors.categoryId) fieldErrors.categoryId = 'Choose a category';
    setErrors(fieldErrors);
    if (!result.data || priceMinor === null) return;
    try {
      if (item) await update({ id: item.id, body: result.data }).unwrap();
      else await create(result.data).unwrap();
      toast.success(item ? 'Item saved' : `${result.data.name} added`);
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{item ? `Edit ${item.name}` : 'New item'}</DialogTitle>
            <DialogDescription>
              Changes go live on every branch as soon as you save.
            </DialogDescription>
          </DialogHeader>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
            <Field id="item-name" label="Name" error={errors.name}>
              <Input
                id="item-name"
                name="name"
                defaultValue={item?.name}
                placeholder="e.g. Margherita"
                autoFocus
                {...invalid('item-name', errors.name)}
              />
            </Field>
            <Field id="item-price" label="Price" error={errors.priceMinor}>
              <PriceInput
                id="item-price"
                currency={currency}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={toAmount(0, currency)}
                {...invalid('item-price', errors.priceMinor)}
              />
            </Field>
          </div>

          <Field id="item-description" label="Description" optional error={errors.description}>
            <Textarea
              id="item-description"
              name="description"
              rows={2}
              defaultValue={item?.description ?? ''}
              placeholder="Tomato, fior di latte, basil"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="item-category" label="Category" icon={Tag} error={errors.categoryId}>
              <Select
                id="item-category"
                value={category}
                onValueChange={setCategory}
                placeholder="Choose a category"
                options={catalog.categories.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field
              id="item-prep"
              label="Prep time"
              icon={Clock}
              hint="Minutes from accepting to ready."
              error={errors.prepTimeMinutes}
            >
              <Input
                id="item-prep"
                name="prepTimeMinutes"
                type="number"
                min={0}
                max={240}
                defaultValue={item?.prepTimeMinutes ?? 10}
                {...invalid('item-prep', errors.prepTimeMinutes)}
              />
            </Field>
          </div>

          <div className="grid gap-2">
            <span className="text-sm font-medium">Photo</span>
            <ImageUpload value={image} onChange={setImage} enabled={catalog.imagesEnabled} />
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
              <Layers className="size-4 text-muted-foreground" aria-hidden /> Choices
            </legend>
            {catalog.modifierGroups.length === 0 ? (
              <p className="rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm text-muted-foreground">
                No choice groups yet. Add some (sizes, extras…) in the Modifiers tab.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {catalog.modifierGroups.map((group) => {
                  const on = groups.includes(group.id);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleGroup(group.id)}
                      title={group.options
                        .map((o) => `${o.name} ${formatDelta(o.priceDeltaMinor, currency)}`.trim())
                        .join(', ')}
                      className={cn(
                        'inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-sm transition-colors focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
                        on
                          ? 'border-primary bg-primary/8 font-medium text-foreground'
                          : 'bg-card text-muted-foreground hover:border-input-hover hover:text-foreground',
                      )}
                    >
                      {group.name}
                      <span className="text-xs text-muted-foreground">
                        {group.options.length} options
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>

          <ScheduleField value={schedule} onChange={setSchedule} noun="item" />

          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border p-4">
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">Available everywhere</span>
              <span className="text-sm text-muted-foreground">
                Off takes it off every branch’s menu. Branches can also mark it sold out on their
                own from the 86 board.
              </span>
            </span>
            <Switch checked={available} onCheckedChange={setAvailable} />
          </label>

          <DialogFooter>
            <SubmitButton pending={creating.isLoading || updating.isLoading}>
              {item ? 'Save item' : 'Add item'}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
