'use client';

import { Mail } from 'lucide-react';
import { registerBody } from '@dishpatch/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { SubmitButton } from '@/components/forms/form-section';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { useSearchParam } from '@/hooks/use-search-param';
import { PasswordInput } from '@/components/forms/password-input';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { useRegisterMutation } from '@/store/api/identity-api';
import { AuthCard, authLinkClass } from './auth-card';
import { useAfterSignIn, useRedirectWhenSignedIn } from './use-redirect-when-signed-in';

export function SignUpForm() {
  useRedirectWhenSignedIn();
  const { next, go } = useAfterSignIn();
  const email = useSearchParam('email') ?? '';
  const [register, { isLoading }] = useRegisterMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(registerBody, {
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      const { user } = await register(result.data).unwrap();
      // New restaurant accounts start by setting up their business.
      go(user, '/onboarding');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <AuthCard
      title="Start delivering with Dishpatch"
      description="Create your account, then set up your first branch in a few minutes."
      footer={
        <>
          Already have an account?{' '}
          <Link
            href={next ? `/sign-in?next=${encodeURIComponent(next)}` : '/sign-in'}
            className={authLinkClass}
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <Field id="name" label="Your name" error={errors.name}>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            required
            {...invalid('name', errors.name)}
          />
        </Field>
        <Field id="email" label="Work email" icon={Mail} error={errors.email}>
          <Input
            key={email /* re-mounts with the invited address once it is read */}
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={email}
            required
            {...invalid('email', errors.email)}
          />
        </Field>
        <Field
          id="password"
          label="Password"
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
        <SubmitButton
          size="lg"
          className="mt-2 w-full"
          pending={isLoading}
          pendingLabel="Creating your account…"
        >
          Create account
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
