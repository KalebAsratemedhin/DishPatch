'use client';

import { createOrganizationBody } from '@dishpatch/contracts';
import { Compass, ExternalLink, Phone, Store } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FormSection, SubmitButton, useSavedFlash } from '@/components/forms/form-section';
import { ImageUpload, type ImageValue } from '@/components/menu/image-upload';
import { PageHeader } from '@/components/page-header';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { Switch } from '@dishpatch/ui/components/switch';
import { useStorefrontUrl } from '@/hooks/use-storefront-url';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useUpdateOrganizationMutation } from '@/store/api/organization-api';

export function OrganizationSettings() {
  const { active } = useActiveOrganization();
  const [update, { isLoading }] = useUpdateOrganizationMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState(active!.name);
  const [phone, setPhone] = useState(active!.phone ?? '');
  const [saved, flash] = useSavedFlash();
  const [listing, setListing] = useState(false);
  const storefrontUrl = useStorefrontUrl();

  async function setListed(listed: boolean) {
    setListing(true);
    try {
      await update({ listed }).unwrap();
      toast.success(
        listed ? 'Your restaurant is now on Dishpatch' : 'Your restaurant is hidden from Dishpatch',
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setListing(false);
    }
  }

  async function setCover(image: ImageValue | null) {
    try {
      await update({ coverPublicId: image?.publicId ?? null }).unwrap();
      toast.success(image ? 'Picture saved' : 'Picture removed');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }
  const cover = active!.cover;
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

        <FormSection
          title="Online ordering"
          description="Customers order from each branch’s own page. Listing also puts you on Dishpatch’s discover page and search."
        >
          <div className="grid gap-3 rounded-2xl border p-4">
            <div className="grid gap-0.5">
              <h3 className="text-sm font-medium">Restaurant picture</h3>
              <p className="text-sm text-muted-foreground">
                Shown on your card in discover and search, and at the top of every branch’s ordering
                page. A wide photo works best. Without one, your card shows a dish from your menu.
              </p>
            </div>
            <ImageUpload
              wide
              value={cover && { publicId: cover.publicId, previewUrl: cover.url }}
              onChange={(image) => void setCover(image)}
            />
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border p-4">
            <Compass className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
            <span className="grid flex-1 gap-0.5">
              <span className="text-sm font-medium">Show on Dishpatch</span>
              <span className="text-sm text-muted-foreground">
                Customers can find your branches by name, dish or area, once your menu has a dish.
                Your ordering links work either way.
              </span>
            </span>
            <Switch
              checked={active!.listed}
              onCheckedChange={setListed}
              disabled={listing}
              aria-label="Show on Dishpatch"
            />
          </label>
          {storefrontUrl && (
            <a
              href={`${storefrontUrl}/discover`}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'outline', className: 'justify-self-start' })}
            >
              <ExternalLink /> Open Dishpatch discover
            </a>
          )}
        </FormSection>
      </form>
    </RoleGate>
  );
}
