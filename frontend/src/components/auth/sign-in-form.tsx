'use client';

import { Mail } from 'lucide-react';
import { loginBody } from '@dishpatch/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { SubmitButton } from '@/components/forms/form-section';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { PasswordInput } from '@/components/forms/password-input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useLoginMutation } from '@/store/api/identity-api';
import { AuthCard, authLinkClass } from './auth-card';
import { useAfterSignIn, useRedirectWhenSignedIn } from './use-redirect-when-signed-in';

export function SignInForm() {
  useRedirectWhenSignedIn();
  const { next, go } = useAfterSignIn();
  const [login, { isLoading }] = useLoginMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(loginBody, {
      email: form.get('email'),
      password: form.get('password'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      const { user } = await login(result.data).unwrap();
      go(user);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  const withNext = (path: string) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);

  return (
    <AuthCard
      title="Welcome back"
      description="Sign in to see today’s orders and deliveries."
      footer={
        <>
          New to Dishpatch?{' '}
          <Link href={withNext('/sign-up')} className={authLinkClass}>
            Create an account
          </Link>
        </>
      }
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
        <Field
          id="password"
          label="Password"
          error={errors.password}
          aside={
            <Link
              href="/forgot-password"
              className="text-sm font-medium text-espresso-soft underline-offset-4 hover:text-primary hover:underline"
            >
              Forgot password?
            </Link>
          }
        >
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            {...invalid('password', errors.password)}
          />
        </Field>
        <SubmitButton
          size="lg"
          className="mt-2 w-full"
          pending={isLoading}
          pendingLabel="Signing in…"
        >
          Sign in
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
