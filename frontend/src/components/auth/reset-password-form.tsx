'use client';

import { passwordSchema } from '@dishpatch/contracts';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { SubmitButton } from '@/components/forms/form-section';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { PasswordInput } from '@/components/forms/password-input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useResetPasswordMutation } from '@/store/api/identity-api';
import { AuthCard, authButtonClass } from './auth-card';

const resetForm = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    message: 'The passwords don’t match',
    path: ['confirm'],
  });

export function ResetPasswordForm() {
  const token = useSearchParams().get('token');
  const [reset, { isLoading, isSuccess }] = useResetPasswordMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(resetForm, {
      password: form.get('password'),
      confirm: form.get('confirm'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data || !token) return;
    try {
      await reset({ token, password: result.data.password }).unwrap();
    } catch (error) {
      setFormError(errorMessage(error, 'This link is invalid or has expired.'));
    }
  }

  if (!token) {
    return (
      <AuthCard
        title="This link is incomplete"
        description="Open the link from your email again, or ask for a new one."
      >
        <Link href="/forgot-password" className={authButtonClass()}>
          Ask for a new link
        </Link>
      </AuthCard>
    );
  }

  if (isSuccess) {
    return (
      <AuthCard
        title="Password changed"
        description="You’ve been signed out everywhere. Sign in with your new password."
      >
        <Link href="/sign-in" className={authButtonClass()}>
          Sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field
          id="password"
          label="New password"
          error={errors.password}
          hint="At least 10 characters."
        >
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            showStrength
            required
            {...invalid('password', errors.password)}
          />
        </Field>
        <Field id="confirm" label="Repeat it" error={errors.confirm}>
          <PasswordInput
            id="confirm"
            name="confirm"
            autoComplete="new-password"
            required
            {...invalid('confirm', errors.confirm)}
          />
        </Field>
        <SubmitButton size="lg" className="mt-2 w-full" pending={isLoading} pendingLabel="Saving…">
          Change password
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
