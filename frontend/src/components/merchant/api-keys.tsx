'use client';

import { API_KEY_SCOPES, createApiKeyBody, type ApiKeyScope } from '@dishpatch/contracts';
import { ClipboardList, Copy, KeyRound, PenLine, Store, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { EmptyState } from '@/components/empty-state';
import { ChoiceCards } from '@dishpatch/ui/components/choice-cards';
import { Field, FieldError, FormError, invalid } from '@dishpatch/ui/components/field';
import { SubmitButton } from '@/components/forms/form-section';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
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
  DialogTrigger,
} from '@dishpatch/ui/components/dialog';
import { Input } from '@dishpatch/ui/components/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dishpatch/ui/components/table';
import { useActiveOrganization } from '@/hooks/use-organization';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import {
  useCreateApiKeyMutation,
  useListApiKeysQuery,
  useRevokeApiKeyMutation,
} from '@/store/api/identity-api';

const SCOPE_LABELS: Record<ApiKeyScope, string> = {
  'branches:read': 'Read branches',
  'orders:read': 'Read orders',
  'orders:write': 'Create and update orders',
};

const SCOPE_ICONS: Record<ApiKeyScope, LucideIcon> = {
  'branches:read': Store,
  'orders:read': ClipboardList,
  'orders:write': PenLine,
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function CreateKeyDialog() {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [create, { isLoading }] = useCreateApiKeyMutation();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(createApiKeyBody, {
      name: form.get('name'),
      scopes: form.getAll('scopes'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      setCreated((await create(result.data).unwrap()).key);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setCreated(null);
      }}
    >
      <DialogTrigger render={<Button />}>Create a key</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        {created ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Copy your key now</DialogTitle>
              <DialogDescription>
                It won’t be shown again. Store it as a secret in the system that will use it.
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input
                readOnly
                value={created}
                className="font-mono text-xs"
                onFocus={(e) => e.target.select()}
              />
              <Button
                variant="outline"
                size="icon"
                aria-label="Copy key"
                onClick={() =>
                  navigator.clipboard.writeText(created).then(() => toast.success('Copied'))
                }
              >
                <Copy />
              </Button>
            </div>
            <DialogFooter showCloseButton />
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Create an API key</DialogTitle>
              <DialogDescription>
                For your POS or other systems. Send it in the <code>x-api-key</code> header.
              </DialogDescription>
            </DialogHeader>
            <FormError message={formError} />
            <Field id="key-name" label="Name" icon={KeyRound} error={errors.name}>
              <Input
                id="key-name"
                name="name"
                placeholder="e.g. Till system"
                {...invalid('key-name', errors.name)}
              />
            </Field>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">What it can do</legend>
              <ChoiceCards
                name="scopes"
                type="checkbox"
                invalid={Boolean(errors.scopes)}
                options={API_KEY_SCOPES.map((scope) => ({
                  value: scope,
                  label: SCOPE_LABELS[scope],
                  description: scope,
                  icon: SCOPE_ICONS[scope],
                }))}
              />
              {errors.scopes && <FieldError>{errors.scopes}</FieldError>}
            </fieldset>
            <DialogFooter>
              <SubmitButton pending={isLoading} pendingLabel="Creating…">
                Create key
              </SubmitButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ApiKeys() {
  const { active } = useActiveOrganization();
  const keys = useListApiKeysQuery(active!.id);
  const [revoke] = useRevokeApiKeyMutation();
  if (keys.isLoading) return <FullPageSpinner />;

  return (
    <>
      <PageHeader
        title="API keys"
        description="Let your own systems read branches, and read or send orders."
        actions={<CreateKeyDialog />}
      />
      {keys.data?.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No API keys yet"
          description="Create a key to connect your till, POS or website. Each key only gets the access you choose."
          action={<CreateKeyDialog />}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead className="hidden md:table-cell">Scopes</TableHead>
              <TableHead className="hidden sm:table-cell">Last used</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.data?.map((key) => (
              <TableRow key={key.id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                      <KeyRound className="size-4" />
                    </span>
                    <div className="grid min-w-0 gap-0.5">
                      <span className="truncate font-medium">{key.name}</span>
                      <code className="w-fit rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                        {key.prefix}…
                      </code>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <div className="flex flex-wrap gap-1">
                    {key.scopes.map((s) => (
                      <Badge
                        key={s}
                        variant="outline"
                        title={SCOPE_LABELS[s]}
                        className="font-mono text-[0.7rem]"
                      >
                        {s}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {key.lastUsedAt ? dateFormat.format(new Date(key.lastUsedAt)) : 'Never'}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Revoke “${key.name}”? Systems using it stop working at once.`,
                        )
                      )
                        return;
                      revoke(key.id)
                        .unwrap()
                        .then(() => toast.success('Key revoked'))
                        .catch((error: unknown) => toast.error(errorMessage(error)));
                    }}
                  >
                    Revoke
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export function ApiKeysPage() {
  return (
    <RoleGate allow={['org_owner']}>
      <ApiKeys />
    </RoleGate>
  );
}
