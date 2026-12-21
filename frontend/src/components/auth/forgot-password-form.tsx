'use client';

import { Mail } from 'lucide-react';
import { forgotPasswordBody } from '@dishpatch/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { SubmitButton } from '@/components/forms/form-section';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useForgotPasswordMutation } from '@/store/api/identity-api';
import { AuthCard, authLinkClass } from './auth-card';

export function ForgotPasswordForm() {
  const [forgot, { isLoading }] = useForgotPasswordMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validate(forgotPasswordBody, {
      email: new FormData(event.currentTarget).get('email'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      await forgot(result.data).unwrap();
      setSentTo(result.data.email);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const back = (
    <Link href="/sign-in" className={authLinkClass}>
      Back to sign in
    </Link>
  );

  if (sentTo) {
    return (
      <AuthCard title="Check your email" footer={back}>
        <p className="text-sm text-muted-foreground">
          If <span className="font-medium text-foreground">{sentTo}</span> has a Dishpatch account,
          we’ve sent it a link to choose a new password. The link works for one hour.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="We’ll email you a link to choose a new one."
      footer={back}
    >
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field id="email" label="Email" icon={Mail} error={errors.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            {...invalid('email', errors.email)}
          />
        </Field>
        <SubmitButton size="lg" className="mt-2 w-full" pending={isLoading} pendingLabel="Sending…">
          Send reset link
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
