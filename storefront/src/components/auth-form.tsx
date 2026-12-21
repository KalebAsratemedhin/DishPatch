'use client';

import { customerRegisterBody, loginBody } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { errorCode, errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { Lock, Mail, Phone, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { safeNext } from '@/lib/orders';
import { useSession, useSignInMutation, useSignUpMutation } from '@/store';

/** Sign in or create a customer account; returns to ?next= afterwards. */
export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next')) ?? '/account';
  const session = useSession();
  const [signIn, signingIn] = useSignInMutation();
  const [signUp, signingUp] = useSignUpMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const signUpMode = mode === 'sign-up';
  const pending = signingIn.isLoading || signingUp.isLoading;

  // Already signed in (or just signed in): carry on.
  useEffect(() => {
    if (session.status === 'signed-in') router.replace(next);
  }, [session.status, next, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setFormError(null);
    try {
      if (signUpMode) {
        const result = validate(customerRegisterBody, form);
        setErrors(result.errors ?? {});
        if (result.data) await signUp(result.data).unwrap();
      } else {
        const result = validate(loginBody, form);
        setErrors(result.errors ?? {});
        if (result.data) await signIn(result.data).unwrap();
      }
    } catch (error) {
      if (errorCode(error) === 'EMAIL_TAKEN') {
        setErrors({ email: 'There’s already an account with this email. Sign in instead.' });
      } else {
        setFormError(errorMessage(error));
      }
    }
  }

  const other = signUpMode ? '/sign-in' : '/sign-up';
  const query = params.get('next') ? `?next=${encodeURIComponent(next)}` : '';

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-12">
      <h1 className="font-heading text-3xl font-semibold">
        {signUpMode ? 'Create your account' : 'Welcome back'}
      </h1>
      <p className="mt-2 text-muted-foreground">
        {signUpMode
          ? 'Checkout fills in your details, and you can follow every order.'
          : 'Sign in to see your orders and check out faster.'}
      </p>
      <form
        onSubmit={onSubmit}
        noValidate
        className="mt-8 grid gap-4 rounded-[1.5rem] border bg-card p-6 shadow-xs"
      >
        <FormError message={formError} />
        {signUpMode && (
          <Field id="name" label="Name" icon={User} error={errors.name}>
            <Input id="name" name="name" autoComplete="name" {...invalid('name', errors.name)} />
          </Field>
        )}
        <Field id="email" label="Email" icon={Mail} error={errors.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            {...invalid('email', errors.email)}
          />
        </Field>
        {signUpMode && (
          <Field
            id="phone"
            label="Phone"
            optional
            icon={Phone}
            error={errors.phone}
            hint="So the restaurant or courier can reach you about an order."
          >
            <Input id="phone" name="phone" type="tel" autoComplete="tel" />
          </Field>
        )}
        <Field
          id="password"
          label="Password"
          icon={Lock}
          error={errors.password}
          hint={signUpMode ? 'At least 10 characters.' : undefined}
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={signUpMode ? 'new-password' : 'current-password'}
            {...invalid('password', errors.password)}
          />
        </Field>
        <Button type="submit" size="lg" disabled={pending} className="mt-2">
          {pending
            ? signUpMode
              ? 'Creating your account…'
              : 'Signing in…'
            : signUpMode
              ? 'Create account'
              : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {signUpMode ? 'Already have an account? ' : 'New here? '}
        <Link href={`${other}${query}`} className="font-medium text-primary hover:underline">
          {signUpMode ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </main>
  );
}
