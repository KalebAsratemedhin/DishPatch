'use client';

import { createOrganizationBody } from '@dishpatch/contracts';
import { Phone, Store } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { Field, FormError, invalid } from '@/components/forms/field';
import { FormSection, SubmitButton, useSavedFlash } from '@/components/forms/form-section';
import { PageHeader } from '@/components/page-header';
import { Input } from '@/components/ui/input';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@/lib/api-error';
import { validate, type FieldErrors } from '@/lib/form';
import { useUpdateOrganizationMutation } from '@/store/api/organization-api';

export function OrganizationSettings() {
  const { active } = useActiveOrganization();
  const [update, { isLoading }] = useUpdateOrganizationMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState(active!.name);
  const [phone, setPhone] = useState(active!.phone ?? '');
  const [saved, flash] = useSavedFlash();
  const dirty = name !== active!.name || phone !== (active!.phone ?? '');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = { name, phone };
    const result = validate(createOrganizationBody, raw);
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await update(raw).unwrap();
      flash();
      toast.success('Settings saved');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <RoleGate allow={['org_owner']}>
      <PageHeader title="Settings" description="Your business as customers and couriers see it." />
      <form onSubmit={onSubmit} noValidate className="grid max-w-5xl gap-10">
        <FormSection
          title="Business details"
          description="How customers, couriers and your team see your business. Applies to every branch."
          footer={
            <>
              <p className="mr-auto text-xs text-muted-foreground">
                {dirty ? 'You have unsaved changes.' : 'Up to date.'}
              </p>
              <SubmitButton pending={isLoading} saved={saved && !dirty} disabled={!dirty}>
                Save changes
              </SubmitButton>
            </>
          }
        >
          <FormError message={formError} />
          <Field id="name" label="Business name" icon={Store} error={errors.name}>
            <Input
              id="name"
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              {...invalid('name', errors.name)}
            />
          </Field>
          <Field
            id="phone"
            label="Phone"
            optional
            icon={Phone}
            error={errors.phone}
            hint="Couriers and our support team call this if an order needs attention."
          >
            <Input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              {...invalid('phone', errors.phone)}
            />
          </Field>
        </FormSection>
      </form>
    </RoleGate>
  );
}
