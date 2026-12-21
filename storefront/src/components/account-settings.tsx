'use client';

import {
  changeCustomerEmailBody,
  changeCustomerPasswordBody,
  updateCustomerBody,
} from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { errorCode, errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { cn } from '@dishpatch/ui/lib/utils';
import { Lock, LogOut, Mail, Phone, ShieldAlert, User } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  useChangeEmailMutation,
  useChangePasswordMutation,
  useDeleteAccountMutation,
  useSession,
  useSignOutMutation,
  useSignOutOtherDevicesMutation,
  useUpdateProfileMutation,
} from '@/store';

/** Profile, sign-in details, sessions, and closing the account. */
export function AccountSettings() {
  return (
    <div className="grid gap-6">
      <Profile />
      <Email />
      <Password />
      <Sessions />
      <Danger />
    </div>
  );
}

function Panel({
  title,
  description,
  children,
  tone,
}: {
  title: string;
  description: string;
  children: ReactNode;
  tone?: 'danger';
}) {
  return (
    <section
      className={cn(
        'grid gap-5 rounded-[1.5rem] border bg-card p-6 md:grid-cols-[15rem_1fr] md:gap-8',
        tone === 'danger' && 'border-destructive/30',
      )}
    >
      <div>
        <h2 className={cn('font-heading text-lg font-semibold', tone && 'text-destructive')}>
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="grid content-start gap-4">{children}</div>
    </section>
  );
}

function Profile() {
  const { customer } = useSession();
  const [update, updating] = useUpdateProfileMutation();
  const [name, setName] = useState(customer!.name);
  const [phone, setPhone] = useState(customer!.phone ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const dirty = name !== customer!.name || phone !== (customer!.phone ?? '');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(updateCustomerBody, { name, phone });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await update(result.data).unwrap();
      toast.success('Details saved');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Panel title="Your details" description="Checkout fills these in for you.">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field id="pf-name" label="Name" icon={User} error={errors.name}>
          <Input
            id="pf-name"
            value={name}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            {...invalid('pf-name', errors.name)}
          />
        </Field>
        <Field
          id="pf-phone"
          label="Phone"
          optional
          icon={Phone}
          error={errors.phone}
          hint="So the restaurant or courier can reach you about an order."
        >
          <Input
            id="pf-phone"
            type="tel"
            value={phone}
            autoComplete="tel"
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          className="justify-self-start"
          disabled={!dirty || updating.isLoading}
        >
          {updating.isLoading ? 'Saving…' : 'Save details'}
        </Button>
      </form>
    </Panel>
  );
}

function Email() {
  const { customer } = useSession();
  const [change, changing] = useChangeEmailMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = validate(changeCustomerEmailBody, Object.fromEntries(new FormData(form)));
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await change(result.data).unwrap();
      form.reset();
      toast.success('Email changed');
    } catch (error) {
      if (errorCode(error) === 'EMAIL_TAKEN') {
        setErrors({ email: 'Another account uses this email' });
      } else setFormError(errorMessage(error));
    }
  }

  return (
    <Panel title="Email" description={`You sign in with ${customer!.email}.`}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field id="em-email" label="New email" icon={Mail} error={errors.email}>
          <Input
            id="em-email"
            name="email"
            type="email"
            autoComplete="email"
            {...invalid('em-email', errors.email)}
          />
        </Field>
        <Field id="em-password" label="Current password" icon={Lock} error={errors.password}>
          <Input
            id="em-password"
            name="password"
            type="password"
            autoComplete="current-password"
            {...invalid('em-password', errors.password)}
          />
        </Field>
        <Button
          type="submit"
          variant="outline"
          className="justify-self-start"
          disabled={changing.isLoading}
        >
          {changing.isLoading ? 'Changing…' : 'Change email'}
        </Button>
      </form>
    </Panel>
  );
}

function Password() {
  const [change, changing] = useChangePasswordMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = validate(changeCustomerPasswordBody, Object.fromEntries(new FormData(form)));
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await change(result.data).unwrap();
      form.reset();
      toast.success('Password changed. Other devices were signed out.');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <Panel title="Password" description="Changing it signs you out everywhere else, but not here.">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field id="pw-current" label="Current password" icon={Lock} error={errors.currentPassword}>
          <Input
            id="pw-current"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            {...invalid('pw-current', errors.currentPassword)}
          />
        </Field>
        <Field
          id="pw-new"
          label="New password"
          icon={Lock}
          error={errors.newPassword}
          hint="At least 10 characters."
        >
          <Input
            id="pw-new"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            {...invalid('pw-new', errors.newPassword)}
          />
        </Field>
        <Button
          type="submit"
          variant="outline"
          className="justify-self-start"
          disabled={changing.isLoading}
        >
          {changing.isLoading ? 'Changing…' : 'Change password'}
        </Button>
      </form>
    </Panel>
  );
}

function Sessions() {
  const router = useRouter();
  const [others, endingOthers] = useSignOutOtherDevicesMutation();
  const [signOut, signingOut] = useSignOutMutation();
  return (
    <Panel
      title="Devices"
      description="Signed in on a shared or lost device? Sign it out from here."
    >
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={endingOthers.isLoading}
          onClick={() =>
            void others()
              .unwrap()
              .then(() => toast.success('Signed out of every other device'))
              .catch((e: unknown) => toast.error(errorMessage(e)))
          }
        >
          Sign out other devices
        </Button>
        <Button
          variant="ghost"
          disabled={signingOut.isLoading}
          onClick={() =>
            void signOut()
              .unwrap()
              .finally(() => router.push('/'))
          }
        >
          <LogOut /> Sign out here
        </Button>
      </div>
    </Panel>
  );
}

function Danger() {
  const [open, setOpen] = useState(false);
  return (
    <Panel
      tone="danger"
      title="Close your account"
      description="Your details, addresses and sign-ins are deleted. Restaurants keep their records of past orders, and your reviews stay, without your name."
    >
      <Button
        variant="outline"
        className="justify-self-start border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        <ShieldAlert /> Close account
      </Button>
      {open && <CloseAccountDialog onClose={() => setOpen(false)} />}
    </Panel>
  );
}

function CloseAccountDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [close, closing] = useDeleteAccountMutation();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError('Enter your password');
      return;
    }
    try {
      await close({ password }).unwrap();
      toast.success('Your account is closed');
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-heading text-xl">Close your account?</DialogTitle>
          <DialogDescription>
            This can’t be undone. You can still order as a guest, or make a new account later.
          </DialogDescription>
        </DialogHeader>
        <form id="close-account" onSubmit={onSubmit} noValidate className="grid gap-3">
          <FormError message={error} />
          <Field id="close-password" label="Your password" icon={Lock}>
            <Input
              id="close-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep my account
          </Button>
          <Button
            type="submit"
            form="close-account"
            variant="destructive"
            disabled={closing.isLoading}
          >
            {closing.isLoading ? 'Closing…' : 'Close account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
