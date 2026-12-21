'use client';

import { updateCustomerBody, type CustomerOrder } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { Field, FormError, invalid } from '@dishpatch/ui/components/field';
import { Input } from '@dishpatch/ui/components/input';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { validate, type FieldErrors } from '@dishpatch/ui/lib/form';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { ChevronRight, Phone, Receipt, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { customerStatus, isActive, itemsSummary, placedAt, statusTone } from '@/lib/orders';
import {
  useMyOrdersQuery,
  useSession,
  useSignOutMutation,
  useUpdateProfileMutation,
} from '@/store';

/** The signed-in customer's orders and details. */
export function Account() {
  const { customer } = useSession();
  const router = useRouter();
  const [signOut, signingOut] = useSignOutMutation();
  return (
    <main className="mx-auto grid w-full max-w-4xl flex-1 gap-12 px-5 py-10 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-semibold">
            Hi, {customer!.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-muted-foreground">{customer!.email}</p>
        </div>
        <Button
          variant="outline"
          disabled={signingOut.isLoading}
          onClick={() =>
            void signOut()
              .unwrap()
              .finally(() => router.push('/'))
          }
        >
          Sign out
        </Button>
      </div>
      <Orders />
      <Details />
    </main>
  );
}

function Orders() {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  return (
    <section className="grid gap-4">
      <h2 className="font-heading text-2xl font-semibold">Your orders</h2>
      <ul className="grid gap-3">
        {cursors.map((cursor, i) => (
          <OrdersPage
            key={cursor ?? 'first'}
            cursor={cursor}
            first={i === 0}
            onMore={
              i === cursors.length - 1 ? (next) => setCursors((c) => [...c, next]) : undefined
            }
          />
        ))}
      </ul>
    </section>
  );
}

function OrdersPage({
  cursor,
  first,
  onMore,
}: {
  cursor?: string;
  first: boolean;
  onMore?: (cursor: string) => void;
}) {
  const page = useMyOrdersQuery({ cursor }, { refetchOnMountOrArgChange: true });
  const orders = page.data?.orders ?? [];
  // Keep live orders fresh while the page is open (only the first page has recent ones).
  const live = first && orders.some(isActive);
  useMyOrdersQuery({ cursor }, { pollingInterval: live ? 20_000 : 0, skip: !live });

  if (page.isLoading) return <Skeleton className="h-24 rounded-2xl" />;
  if (page.isError) return <p className="text-destructive">{errorMessage(page.error)}</p>;
  if (first && orders.length === 0) {
    return (
      <li className="grid justify-items-center gap-2 rounded-2xl border border-dashed px-6 py-12 text-center">
        <Receipt className="size-7 text-muted-foreground/60" aria-hidden />
        <p className="font-medium">No orders yet</p>
        <p className="text-sm text-muted-foreground">
          Orders you place while signed in show up here.
        </p>
        <Link href="/discover" className={buttonVariants({ className: 'mt-3' })}>
          Find a restaurant
        </Link>
      </li>
    );
  }
  return (
    <>
      {orders.map((order) => (
        <li key={order.id}>
          <OrderRow order={order} />
        </li>
      ))}
      {onMore && page.data?.nextCursor && (
        <li className="text-center">
          <Button variant="outline" onClick={() => onMore(page.data!.nextCursor!)}>
            Show older orders
          </Button>
        </li>
      )}
    </>
  );
}

function OrderRow({ order }: { order: CustomerOrder }) {
  return (
    <Link
      href={`/account/orders/${order.id}`}
      className="flex items-center gap-4 rounded-2xl border bg-card p-4 transition-colors hover:border-input-hover"
    >
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{order.restaurantName ?? 'Restaurant'}</span>
          {order.branchName && (
            <span className="text-sm text-muted-foreground">{order.branchName}</span>
          )}
          <Badge size="sm" variant={statusTone(order)}>
            {customerStatus(order)}
          </Badge>
        </p>
        <p className="truncate text-sm text-muted-foreground">{itemsSummary(order)}</p>
        <p className="text-xs text-muted-foreground">
          #{order.number} · {placedAt(order.createdAt)}
        </p>
      </div>
      <span className="font-medium tabular-nums">
        {formatMoney(order.totalMinor, order.currency)}
      </span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
    </Link>
  );
}

function Details() {
  const { customer } = useSession();
  const [update, updating] = useUpdateProfileMutation();
  const [name, setName] = useState(customer!.name);
  const [phone, setPhone] = useState(customer!.phone ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const dirty = name !== customer!.name || phone !== (customer!.phone ?? '');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(updateCustomerBody, { name, phone });
    setErrors(result.errors ?? {});
    setFormError(null);
    setMessage(null);
    if (!result.data) return;
    try {
      await update(result.data).unwrap();
      setMessage('Saved.');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <section id="details" className="grid scroll-mt-6 gap-4">
      <div>
        <h2 className="font-heading text-2xl font-semibold">Your details</h2>
        <p className="mt-1 text-sm text-muted-foreground">Checkout fills these in for you.</p>
      </div>
      <form
        onSubmit={onSubmit}
        noValidate
        className="grid max-w-xl gap-4 rounded-[1.5rem] border bg-card p-6"
      >
        <FormError message={formError} />
        <Field id="acct-name" label="Name" icon={User} error={errors.name}>
          <Input
            id="acct-name"
            value={name}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            {...invalid('acct-name', errors.name)}
          />
        </Field>
        <Field id="acct-phone" label="Phone" optional icon={Phone} error={errors.phone}>
          <Input
            id="acct-phone"
            type="tel"
            value={phone}
            autoComplete="tel"
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!dirty || updating.isLoading}>
            {updating.isLoading ? 'Saving…' : 'Save details'}
          </Button>
          {message && !dirty && (
            <span className="text-sm text-success" role="status">
              {message}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
