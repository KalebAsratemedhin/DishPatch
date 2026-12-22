'use client';

import {
  notificationSettingsBody,
  type MessageKind,
  type NotificationSettings,
  type OptionalMessageKind,
} from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { Field, invalid } from '@dishpatch/ui/components/field';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Input } from '@dishpatch/ui/components/input';
import { Select } from '@dishpatch/ui/components/select';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { Switch } from '@dishpatch/ui/components/switch';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { Image as ImageIcon, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { FormSection, SubmitButton, useSavedFlash } from '@/components/forms/form-section';
import { PageHeader } from '@/components/page-header';
import { useActiveOrganization } from '@/hooks/use-organization';
import {
  useCustomerMessagesQuery,
  useEmailPreviewQuery,
  useNotificationSettingsQuery,
  useSetNotificationSettingsMutation,
} from '@/store/api/notifications-api';
import { MESSAGE_LABELS, MessageList } from './message-list';

const CHOICES: { kind: OptionalMessageKind; description: string }[] = [
  { kind: 'order_accepted', description: 'When you accept. Deliveries include the tracking link.' },
  { kind: 'order_ready', description: 'Pickup orders, when you mark them ready.' },
  { kind: 'on_the_way', description: 'When the order leaves, with the arrival time.' },
  { kind: 'delivered', description: 'When the order has been handed over.' },
];

/** Which emails customers get, how they look, and what became of the recent ones. */
export function CustomerEmails() {
  const { active } = useActiveOrganization();
  const org = active!;
  const owner = org.role === 'org_owner';
  const settings = useNotificationSettingsQuery(org.id, { skip: !owner });
  return (
    <RoleGate allow={['org_owner']}>
      <PageHeader
        title="Customer emails"
        description="Dishpatch keeps your customers posted about their orders, in your name."
      />
      {settings.data ? (
        <SettingsForm
          key={JSON.stringify(settings.data)}
          initial={settings.data}
          organizationId={org.id}
          organizationName={org.name}
        />
      ) : settings.isError ? (
        <FullPageMessage
          title="We couldn’t load your email settings"
          description={errorMessage(settings.error)}
          action={<Button onClick={() => settings.refetch()}>Try again</Button>}
        />
      ) : (
        <FullPageSpinner />
      )}
      {owner && <RecentEmails organizationId={org.id} />}
    </RoleGate>
  );
}

function SettingsForm({
  initial,
  organizationId,
  organizationName,
}: {
  initial: NotificationSettings;
  organizationId: string;
  organizationName: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [save, saving] = useSetNotificationSettingsMutation();
  const [saved, flash] = useSavedFlash();
  const set = (change: Partial<NotificationSettings>) => setDraft((d) => ({ ...d, ...change }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const result = validate(notificationSettingsBody, draft);
    setErrors(result.errors ?? {});
    if (!result.data) return;
    save({ organizationId, body: result.data })
      .unwrap()
      .then(() => {
        flash();
        toast.success('Email settings saved');
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));
  }

  const submit = (
    <SubmitButton pending={saving.isLoading} saved={saved && !dirty} disabled={!dirty}>
      Save changes
    </SubmitButton>
  );
  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-5xl gap-10">
      <FormSection
        title="What customers receive"
        description="Customers always hear about it when an order is rejected, cancelled or can’t be delivered."
        footer={submit}
      >
        {CHOICES.map(({ kind, description }) => (
          <label
            key={kind}
            className="flex cursor-pointer items-start gap-3 rounded-2xl border p-4"
          >
            <span className="grid flex-1 gap-0.5">
              <span className="text-sm font-medium">{MESSAGE_LABELS[kind]}</span>
              <span className="text-sm text-muted-foreground">{description}</span>
            </span>
            <Switch
              checked={draft.enabled[kind]}
              onCheckedChange={(on) => set({ enabled: { ...draft.enabled, [kind]: on } })}
            />
          </label>
        ))}
      </FormSection>

      <FormSection
        title="Look and replies"
        description="Used in every email, for all your branches."
        footer={submit}
      >
        <Field id="accentColor" label="Accent colour" error={errors.accentColor}>
          <div className="flex items-center gap-3">
            <input
              type="color"
              aria-label="Pick a colour"
              value={/^#[0-9a-f]{6}$/i.test(draft.accentColor) ? draft.accentColor : '#000000'}
              onChange={(e) => set({ accentColor: e.target.value })}
              className="size-11 cursor-pointer rounded-xl border bg-card p-1"
            />
            <Input
              id="accentColor"
              value={draft.accentColor}
              onChange={(e) => set({ accentColor: e.target.value })}
              className="w-32"
              {...invalid('accentColor', errors.accentColor)}
            />
          </div>
        </Field>
        <Field
          id="logoUrl"
          label="Logo link"
          optional
          icon={ImageIcon}
          error={errors.logoUrl}
          hint="An https:// address of a PNG or JPG. Without one, your business name is shown."
        >
          <Input
            id="logoUrl"
            type="url"
            value={draft.logoUrl ?? ''}
            onChange={(e) => set({ logoUrl: e.target.value || null })}
            {...invalid('logoUrl', errors.logoUrl)}
          />
        </Field>
        <Field
          id="replyTo"
          label="Replies go to"
          optional
          icon={Mail}
          error={errors.replyTo}
          hint="Without one, customers can’t reply, but they do see your phone number."
        >
          <Input
            id="replyTo"
            type="email"
            value={draft.replyTo ?? ''}
            onChange={(e) => set({ replyTo: e.target.value || null })}
            {...invalid('replyTo', errors.replyTo)}
          />
        </Field>
        <Field id="signature" label="Closing line" optional error={errors.signature}>
          <Input
            id="signature"
            maxLength={300}
            placeholder="Thanks for ordering directly from us!"
            value={draft.signature ?? ''}
            onChange={(e) => set({ signature: e.target.value || null })}
            {...invalid('signature', errors.signature)}
          />
        </Field>
      </FormSection>

      <FormSection title="Preview" description="With your changes, before you save them.">
        <Preview
          draft={draft}
          organizationId={organizationId}
          organizationName={organizationName}
        />
      </FormSection>
    </form>
  );
}

function Preview({
  draft,
  organizationId,
  organizationName,
}: {
  draft: NotificationSettings;
  organizationId: string;
  organizationName: string;
}) {
  const [kind, setKind] = useState<MessageKind>('order_accepted');
  // Follow the form after a pause in typing, and only while it's valid.
  const [settled, setSettled] = useState(draft);
  useEffect(() => {
    const timer = setTimeout(() => {
      const parsed = notificationSettingsBody.safeParse(draft);
      if (parsed.success) setSettled(parsed.data);
    }, 400);
    return () => clearTimeout(timer);
  }, [draft]);
  const preview = useEmailPreviewQuery({
    organizationId,
    organizationName,
    kind,
    settings: settled,
  });
  return (
    <>
      <Select
        aria-label="Email to preview"
        value={kind}
        onValueChange={(v) => setKind(v as MessageKind)}
        options={Object.entries(MESSAGE_LABELS).map(([value, label]) => ({ value, label }))}
      />
      {preview.data ? (
        <div className="overflow-hidden rounded-2xl border">
          <p className="border-b bg-muted/40 px-4 py-2.5 text-sm">
            <span className="text-muted-foreground">Subject: </span>
            {preview.data.subject}
          </p>
          <iframe
            title="Email preview"
            // No scripts, no forms, no access to this page.
            sandbox=""
            srcDoc={preview.data.html}
            className="h-[30rem] w-full bg-white"
          />
        </div>
      ) : preview.isError ? (
        <p className="text-sm text-destructive">{errorMessage(preview.error)}</p>
      ) : (
        <Skeleton className="h-96 rounded-2xl" />
      )}
    </>
  );
}

function RecentEmails({ organizationId }: { organizationId: string }) {
  const [filter, setFilter] = useState('all');
  const messages = useCustomerMessagesQuery(
    { organizationId, problems: filter === 'problems' },
    { pollingInterval: 30_000 },
  );
  return (
    <section className="mt-12 grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Recent emails</h2>
        <Select
          aria-label="Show"
          className="w-48"
          value={filter}
          onValueChange={(v) => setFilter(v ?? 'all')}
          options={[
            { value: 'all', label: 'All emails' },
            { value: 'problems', label: 'Didn’t arrive' },
          ]}
        />
      </div>
      {messages.isError ? (
        <p className="text-sm text-destructive">{errorMessage(messages.error)}</p>
      ) : !messages.data ? (
        <Skeleton className="h-32 rounded-2xl" />
      ) : messages.data.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
          {filter === 'problems' ? 'Every recent email got through.' : 'No emails sent yet.'}
        </p>
      ) : (
        <MessageList messages={messages.data} showOrder />
      )}
    </section>
  );
}
