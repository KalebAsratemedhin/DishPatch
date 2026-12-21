'use client';

import { categoryBody, type MenuCategory, type ServiceHours } from '@dishpatch/contracts';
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
import { Textarea } from '@dishpatch/ui/components/textarea';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useCreateCategoryMutation, useUpdateCategoryMutation } from '@/store/api/catalog-api';
import { ScheduleField } from './schedule-field';

/** Adds a category, or edits `category`. Mount it only while open (fresh state each time). */
export function CategoryDialog({
  category,
  onClose,
}: {
  category?: MenuCategory;
  onClose: () => void;
}) {
  const [schedule, setSchedule] = useState<ServiceHours | null>(category?.schedule ?? null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [create, creating] = useCreateCategoryMutation();
  const [update, updating] = useUpdateCategoryMutation();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(categoryBody, {
      name: form.get('name'),
      description: form.get('description'),
      schedule,
    });
    setErrors(result.errors ?? {});
    if (!result.data) return;
    try {
      if (category) await update({ id: category.id, body: result.data }).unwrap();
      else await create(result.data).unwrap();
      toast.success(category ? 'Category saved' : `${result.data.name} added`);
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{category ? 'Edit category' : 'New category'}</DialogTitle>
            <DialogDescription>
              Categories group the menu, e.g. Starters, Pizzas, Drinks. Every branch shares them.
            </DialogDescription>
          </DialogHeader>
          <FormError message={formError} />
          <Field id="category-name" label="Name" error={errors.name}>
            <Input
              id="category-name"
              name="name"
              defaultValue={category?.name}
              placeholder="e.g. Pizzas"
              autoFocus
              {...invalid('category-name', errors.name)}
            />
          </Field>
          <Field id="category-description" label="Description" optional error={errors.description}>
            <Textarea
              id="category-description"
              name="description"
              rows={2}
              defaultValue={category?.description ?? ''}
              placeholder="Stone-baked, 12 inch"
            />
          </Field>
          <ScheduleField value={schedule} onChange={setSchedule} noun="category" />
          <DialogFooter>
            <SubmitButton pending={creating.isLoading || updating.isLoading}>
              {category ? 'Save category' : 'Add category'}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
