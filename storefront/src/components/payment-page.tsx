'use client';

import type { OrderPayment } from '@dishpatch/contracts';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage, errorStatus } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { CheckCircle2, CreditCard, Loader2, RotateCcw, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import { finishPaying } from '@/lib/cart';
import { useOrderPaymentQuery, useSession } from '@/store';

/** After the card payment page: confirms the payment, or offers to try again. */
export function PaymentPage({
  token,
  cancelled,
}: {
  token: string;
  /** They left the payment page without paying. */
  cancelled: boolean;
}) {
  const first = useOrderPaymentQuery(token, { refetchOnMountOrArgChange: true });
  const waiting = first.data?.status === 'pending';
  const payment = useOrderPaymentQuery(token, { pollingInterval: waiting ? 3_000 : 0 }).data;
  const signedIn = useSession().status === 'signed-in';

  const paidOrder = payment?.status === 'paid' ? payment.orderId : null;
  const branchId = payment?.branchId;
  useEffect(() => {
    if (paidOrder && branchId) finishPaying(paidOrder, branchId);
  }, [paidOrder, branchId]);

  if (!payment) {
    if (first.isLoading || !first.isError) return <FullPageSpinner label="Checking your payment" />;
    const missing = errorStatus(first.error) === 404;
    return (
      <FullPageMessage
        title={missing ? 'This payment link doesn’t work' : 'We couldn’t check your payment'}
        description={missing ? undefined : errorMessage(first.error)}
        action={!missing && <Button onClick={() => first.refetch()}>Try again</Button>}
      />
    );
  }

  const restaurant = payment.restaurantName ?? 'The restaurant';
  const menu = (
    <Link href={`/${payment.branchId}`} className={buttonVariants({ variant: 'outline' })}>
      Back to the menu
    </Link>
  );
  const follow = signedIn && (
    <Link href={`/account/orders/${payment.orderId}`} className={buttonVariants({ size: 'lg' })}>
      Follow your order
    </Link>
  );

  switch (payment.status) {
    case 'pending':
      return (
        <Result
          payment={payment}
          icon={
            cancelled ? (
              <CreditCard className="size-14 text-muted-foreground" aria-hidden />
            ) : (
              <Loader2 className="size-14 animate-spin text-primary" aria-hidden />
            )
          }
          title={cancelled ? 'Your order isn’t paid yet' : 'Confirming your payment'}
          text={
            cancelled
              ? `${restaurant} gets it as soon as you pay. You haven’t been charged.`
              : 'This usually takes a few seconds. Keep this page open.'
          }
        >
          {payment.paymentUrl && (
            <a
              href={payment.paymentUrl}
              className={buttonVariants(
                cancelled ? { size: 'lg' } : { variant: 'link', size: 'sm' },
              )}
            >
              {cancelled ? 'Pay now' : 'Didn’t finish paying? Go back to payment'}
            </a>
          )}
          {cancelled && menu}
        </Result>
      );
    case 'paid':
    case 'none':
      return (
        <Result
          payment={payment}
          icon={<CheckCircle2 className="size-14 text-success" aria-hidden />}
          title={payment.status === 'paid' ? 'Paid. Thank you!' : 'Order sent'}
          text={
            payment.orderStatus === 'received'
              ? `${restaurant} has your order and will confirm it shortly.`
              : `${restaurant} has your order.`
          }
        >
          {follow || (
            <p className="text-sm text-muted-foreground">
              We’ll email you as your order moves along. Quote your order number if you call the
              restaurant.
            </p>
          )}
          {menu}
        </Result>
      );
    case 'refunding':
    case 'refunded':
      return (
        <Result
          payment={payment}
          icon={<RotateCcw className="size-14 text-muted-foreground" aria-hidden />}
          title={
            payment.status === 'refunded'
              ? 'Your payment was refunded'
              : 'Your payment is being refunded'
          }
          text={`${restaurant} couldn’t take this order. The money can take a few days to show on your card.`}
        >
          {menu}
        </Result>
      );
    case 'expired':
      return (
        <Result
          payment={payment}
          icon={<XCircle className="size-14 text-muted-foreground" aria-hidden />}
          title="This order wasn’t paid in time"
          text="You haven’t been charged. Order again from the menu; your basket may still be there."
        >
          {menu}
        </Result>
      );
  }
}

function Result({
  payment,
  icon,
  title,
  text,
  children,
}: {
  payment: OrderPayment;
  icon: ReactNode;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-5 py-16 text-center">
      {icon}
      <div className="grid gap-2" role="status">
        <h1 className="font-heading text-3xl font-semibold">{title}</h1>
        <p className="text-muted-foreground">{text}</p>
      </div>
      <dl className="grid w-full grid-cols-2 gap-3 rounded-2xl border p-4 text-left">
        <div>
          <dt className="text-xs text-muted-foreground">Order number</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">
            #{payment.orderNumber}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Total</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">
            {formatMoney(payment.totalMinor, payment.currency)}
          </dd>
        </div>
      </dl>
      {children}
    </main>
  );
}
