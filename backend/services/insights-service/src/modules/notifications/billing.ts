import { invoiceIssued, paymentFailed, type EventEnvelope } from '@dishpatch/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import { addAlert } from './alerts.js';
import { buttonHtml, layout, p, type RenderedEmail } from './templates.js';

type Tx = Prisma.TransactionClient;

const ACCENT = '#b84a2b';

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100);
const day = (iso: string) =>
  new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );
const month = (iso: string) =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(iso),
  );

/** An email from Dishpatch itself to a restaurant's owners. */
function render(
  subject: string,
  heading: string,
  lines: string[],
  button: { label: string; url: string },
  organizationName: string,
): RenderedEmail {
  const footer = `Sent by Dishpatch to the owners of ${organizationName}`;
  return {
    subject,
    text: ['Hi,', '', ...lines, '', `${button.label}:`, button.url, '', footer].join('\n'),
    html: layout({
      title: subject,
      accent: ACCENT,
      brand: `<span style="font-size:20px;font-weight:700;color:${ACCENT}">Dishpatch</span>`,
      heading,
      content: `${p('Hi,')}${lines.map(p).join('')}${buttonHtml(button, ACCENT)}`,
      footer,
    }),
  };
}

/** Tells owners about invoices and failed payments. Runs inside the consumer's transaction. */
export async function onBillingEvent(
  tx: Tx,
  event: EventEnvelope,
  now: Date,
  appUrl: string,
): Promise<void> {
  const url = `${appUrl.replace(/\/$/, '')}/dashboard/billing`;
  const queue = (organizationId: string, recipients: string[], email: RenderedEmail) =>
    tx.accountMessage.createMany({
      data: recipients.map((recipient) => ({
        organizationId,
        recipient,
        ...email,
        nextAttemptAt: now,
        createdAt: now,
      })),
    });

  if (event.type === invoiceIssued.type) {
    const i = invoiceIssued.payload.parse(event.payload);
    const total = money(i.totalMinor, i.currency);
    await queue(
      i.organizationId,
      i.billingEmails,
      render(
        `Your Dishpatch invoice for ${month(i.periodStart)}: ${total}`,
        `Your invoice for ${month(i.periodStart)}`,
        [
          `Invoice ${i.number} for ${i.organizationName} comes to ${total}.`,
          i.card
            ? `We’ll charge it to your ${i.card}. There’s nothing you need to do.`
            : 'There’s no card on file. You can add one or pay this invoice under Billing.',
        ],
        { label: 'See the invoice', url },
        i.organizationName,
      ),
    );
    return;
  }

  if (event.type === paymentFailed.type) {
    const f = paymentFailed.payload.parse(event.payload);
    const total = money(f.totalMinor, f.currency);
    const reason = f.reason.replace(/\.$/, '');
    const next = f.nextAttemptAt
      ? `We’ll try again on ${day(f.nextAttemptAt)}. To sort it out sooner, update your card or pay now.`
      : 'We won’t try again by ourselves, and your plan’s extras are off until it’s paid. Orders and deliveries keep working.';
    await queue(
      f.organizationId,
      f.billingEmails,
      render(
        f.nextAttemptAt
          ? `We couldn’t charge ${total} for Dishpatch`
          : `Your Dishpatch plan is paused: ${total} unpaid`,
        'Your payment didn’t go through',
        [`We couldn’t collect ${total} for invoice ${f.number}: ${reason}.`, next],
        { label: 'Fix it under Billing', url },
        f.organizationName,
      ),
    );
    await addAlert(
      tx,
      {
        kind: 'payment_failed',
        title: `Payment of ${total} failed`,
        body: `${reason}. ${f.nextAttemptAt ? `We’ll try again on ${day(f.nextAttemptAt)}.` : 'Pay it under Billing to get your plan back.'}`,
        organizationId: f.organizationId,
      },
      now,
      f.nextAttemptAt
        ? undefined
        : { body: `${f.organizationName} hasn’t paid ${f.number} after ${f.attempt} attempts.` },
    );
  }
}
