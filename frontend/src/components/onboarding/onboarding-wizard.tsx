'use client';

import { createOrganizationBody, type Branch, type Organization } from '@dishpatch/contracts';
import { ArrowRight, Check, Clock, LogOut, MapPinned, Phone, Store, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { RequireSession } from '@/components/auth/guards';
import { BranchForm } from '@/components/branches/branch-form';
import { DEFAULT_HOURS, HOURS_PRESETS } from '@/components/branches/service-hours-editor';
import { weekdayIn } from '@/components/branches/hours';
import { ServiceHoursForm } from '@/components/branches/service-hours-form';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { Logo } from '@/components/landing/logo';
import { LottieSvg } from '@/components/landing/lottie-svg';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { Input } from '@dishpatch/ui/components/input';
import { useActiveOrganization } from '@/hooks/use-organization';
import { useSearchParam } from '@/hooks/use-search-param';
import { useSession } from '@/hooks/use-session';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { cn } from '@dishpatch/ui/lib/utils';
import { useLogoutMutation } from '@/store/api/identity-api';
import {
  useCreateBranchMutation,
  useCreateOrganizationMutation,
  useSetServiceHoursMutation,
} from '@/store/api/organization-api';

const ENTER =
  'animate-in fade-in slide-in-from-bottom-3 fill-mode-both duration-500 ease-out motion-reduce:animate-none';

const STEPS = [
  { title: 'Your business', description: 'The name customers know you by', icon: Store },
  { title: 'Your kitchen', description: 'Where couriers collect orders', icon: MapPinned },
  { title: 'Opening hours', description: 'When you take orders', icon: Clock },
];

/** Vertical steps in the sidebar (large screens). */
function StepList({ current }: { current: number }) {
  return (
    <ol className="relative grid gap-7">
      <span aria-hidden="true" className="absolute top-5 bottom-5 left-5 w-px bg-cream/15" />
      {STEPS.map((step, i) => {
        const done = i < current;
        const active = i === current;
        const Icon = step.icon;
        return (
          <li
            key={step.title}
            aria-current={active ? 'step' : undefined}
            className="relative flex items-start gap-4"
          >
            <span
              className={cn(
                'relative flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors duration-500',
                done && 'border-basil bg-basil text-white',
                active &&
                  'border-primary bg-primary text-primary-foreground shadow-[0_0_0_6px_color-mix(in_oklch,var(--primary)_20%,transparent)]',
                !done && !active && 'border-cream/20 bg-espresso text-cream/50',
              )}
            >
              {done ? <Check className="size-4" strokeWidth={3} /> : <Icon className="size-4" />}
            </span>
            <span className="pt-1">
              <span className={cn('block font-medium', !done && !active && 'text-cream/60')}>
                {step.title}
              </span>
              <span className="block text-sm text-cream/55">{step.description}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Progress for small screens. */
function MobileProgress({ current }: { current: number }) {
  return (
    <div className="mb-8 lg:hidden">
      <div className="mb-2 flex justify-between text-sm">
        <span className="font-medium">{STEPS[current]?.title}</span>
        <span className="text-muted-foreground">
          Step {Math.min(current + 1, STEPS.length)} of {STEPS.length}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-espresso/10">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${((current + 1) / STEPS.length) * 100}%` }}
        />
      </div>
    </div>
  );
}

function StepHeading({
  step,
  title,
  description,
}: {
  step: number;
  title: string;
  description: ReactNode;
}) {
  return (
    <header className="mb-8">
      <p className="mb-2 hidden text-sm font-semibold tracking-wide text-primary uppercase lg:block">
        Step {step + 1} of {STEPS.length}
      </p>
      <h1 className="font-display text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
        {title}
      </h1>
      <p className="mt-3 max-w-2xl text-lg text-pretty text-muted-foreground">{description}</p>
    </header>
  );
}

function BusinessStep({ onDone }: { onDone: (org: Organization) => void }) {
  const [create, { isLoading }] = useCreateOrganizationMutation();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = validate(createOrganizationBody, {
      name: form.get('name'),
      phone: form.get('phone'),
    });
    setErrors(result.errors ?? {});
    setFormError(null);
    if (!result.data) return;
    try {
      onDone(await create(result.data).unwrap());
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-lg gap-5">
      <FormError message={formError} />
      <Field
        id="name"
        label="Business name"
        icon={Store}
        error={errors.name}
        hint="If you run several branches, use the brand’s name. You’ll name each branch next."
      >
        <Input
          id="name"
          name="name"
          autoComplete="organization"
          placeholder="e.g. Pasta Place"
          autoFocus
          {...invalid('name', errors.name)}
        />
      </Field>
      <Field id="phone" label="Business phone" optional icon={Phone} error={errors.phone}>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" />
      </Field>
      <div>
        <Button type="submit" size="lg" disabled={isLoading} className="mt-2 gap-2">
          {isLoading ? 'Creating…' : 'Continue'}
          {!isLoading && <ArrowRight />}
        </Button>
      </div>
    </form>
  );
}

function Ready({ branch }: { branch: Branch }) {
  const next = [
    {
      href: '/dashboard/team',
      icon: Users,
      title: 'Invite your team',
      text: 'Add managers and staff, each to their branch.',
    },
    {
      href: '/dashboard/branches/new',
      icon: MapPinned,
      title: 'Add another branch',
      text: 'Every kitchen gets its own area and hours.',
    },
  ];
  return (
    <div className={cn(ENTER, 'mx-auto max-w-2xl py-6 text-center')}>
      <div className="mx-auto mb-6 flex size-16 items-center justify-center rounded-full bg-basil text-white shadow-[0_0_0_10px_rgb(47_143_91/0.15)]">
        <Check className="size-8" strokeWidth={3} />
      </div>
      <h1 className="font-display text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        {branch.name} is ready for orders
      </h1>
      <p className="mx-auto mt-4 max-w-lg text-lg text-muted-foreground">
        We deliver within {branch.deliveryRadiusKm} km of {branch.address.line1} during your opening
        hours. You can change any of this from your dashboard.
      </p>
      <LottieSvg src="/lottie/scooter.json" className="mx-auto -my-2 w-56" />
      <div className="grid gap-3 text-left sm:grid-cols-2">
        {next.map(({ href, icon: Icon, title, text }) => (
          <Link
            key={href}
            href={href}
            className="group rounded-2xl border bg-white p-5 transition-colors hover:border-primary/40"
          >
            <Icon className="mb-3 size-5 text-primary" />
            <span className="block font-medium">{title}</span>
            <span className="block text-sm text-muted-foreground">{text}</span>
          </Link>
        ))}
      </div>
      <Link href="/dashboard" className={buttonVariants({ size: 'lg', className: 'group mt-8' })}>
        Go to your dashboard
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}

function Wizard() {
  const router = useRouter();
  const addingAnother = useSearchParam('new') === '1';
  const { user } = useSession();
  const { organizations, isListLoading, select } = useActiveOrganization();
  const [logout] = useLogoutMutation();
  const [step, setStep] = useState(0);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [finished, setFinished] = useState(false);
  const [createBranch] = useCreateBranchMutation();
  const [setHours] = useSetServiceHoursMutation();

  // Someone who already has an organization goes to it (unless adding another). Not once this
  // wizard has created one: the refreshed list then includes it.
  const leave = !isListLoading && organizations.length > 0 && !addingAnother && !organization;

  useEffect(() => {
    if (leave) router.replace('/dashboard');
  }, [leave, router]);

  if (isListLoading || leave) return <FullPageSpinner />;

  const toDashboard = () => router.replace('/dashboard');
  const skip = (
    <Button type="button" variant="ghost" onClick={toDashboard}>
      Finish later
    </Button>
  );

  let content: ReactNode;
  if (finished && branch) {
    content = <Ready branch={branch} />;
  } else if (step === 0) {
    content = (
      <>
        <StepHeading
          step={0}
          title={`Welcome${user ? `, ${user.name.split(' ')[0]}` : ''}. Let’s set up your business.`}
          description="Three short steps and your kitchen is ready to take delivery orders."
        />
        <BusinessStep
          onDone={(org) => {
            setOrganization(org);
            select(org.id);
            setStep(1);
          }}
        />
      </>
    );
  } else if (step === 1 && organization) {
    content = (
      <>
        <StepHeading
          step={1}
          title="Where is your kitchen?"
          description="Search for the address or click the map, then drag the pin to the door couriers should use. The circle shows how far you deliver."
        />
        <BranchForm
          mode="create"
          submitLabel="Continue"
          secondary={skip}
          onSubmit={async (body) => {
            const created = await createBranch({
              ...body,
              serviceHours: DEFAULT_HOURS,
              organizationId: organization.id,
            }).unwrap();
            setBranch(created);
            setStep(2);
          }}
        />
      </>
    );
  } else if (step === 2 && branch) {
    content = (
      <>
        <StepHeading
          step={2}
          title={`When is ${branch.name} open?`}
          description="Orders are only taken during these hours, in the branch’s local time. Start from a common pattern and adjust any day."
        />
        <ServiceHoursForm
          initial={HOURS_PRESETS[0]!.hours}
          presets={HOURS_PRESETS}
          today={weekdayIn(branch.timezone)}
          timezone={branch.timezone}
          submitLabel="Finish setup"
          secondary={skip}
          onSubmit={async (hours) => {
            setBranch(await setHours({ id: branch.id, hours }).unwrap());
            setFinished(true);
          }}
        />
      </>
    );
  }

  const width = finished ? 'max-w-3xl' : step === 1 ? 'max-w-6xl' : 'max-w-3xl';

  return (
    <div className="flex min-h-svh flex-1">
      <aside className="sticky top-0 hidden h-svh w-80 shrink-0 flex-col overflow-hidden bg-espresso p-8 text-cream [--primary:var(--sidebar-primary)] lg:flex">
        <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-primary/25 blur-[90px]" />
        <Link href="/" aria-label="Dishpatch home" className="relative mb-14 inline-block">
          <Logo tone="theme" />
        </Link>
        <div className="relative">
          <p className="mb-8 font-display text-2xl leading-snug font-semibold">
            Let’s get you delivering.
          </p>
          <StepList current={finished ? STEPS.length : step} />
        </div>
        <div className="relative mt-auto">
          <LottieSvg src="/lottie/scooter.json" className="-mb-2 w-36 opacity-90" />
          <div className="border-t border-cream/10 pt-4 text-sm text-cream/60">
            Signed in as {user?.email}
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.replace('/sign-in');
              }}
              className="mt-1 flex items-center gap-1.5 text-cream/80 hover:text-cream"
            >
              <LogOut className="size-3.5" /> Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-5 py-6 sm:px-10 lg:px-14 lg:py-14">
        <Link href="/" aria-label="Dishpatch home" className="mb-8 inline-block lg:hidden">
          <Logo tone="theme" />
        </Link>
        <div className={cn('mx-auto w-full', width)}>
          {!finished && <MobileProgress current={step} />}
          <div key={finished ? 'done' : step} className={ENTER}>
            {content}
          </div>
          {!finished && step === 0 && (
            <p className="mt-10 border-t pt-4 text-sm text-muted-foreground">
              Here to ride, not to run a restaurant?{' '}
              <Link href="/courier/apply" className="font-medium text-primary hover:underline">
                Apply to deliver with Dishpatch
              </Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export function OnboardingWizard() {
  return (
    <RequireSession>
      <Wizard />
    </RequireSession>
  );
}
