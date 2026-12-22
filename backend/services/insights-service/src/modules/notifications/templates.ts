import type { MessageKind, NotificationSettings } from '@dishpatch/contracts';

export type ProblemType = 'rejected' | 'cancelled' | 'failed';

/** Everything an email can mention. */
export interface EmailContent {
  kind: MessageKind;
  settings: NotificationSettings;
  restaurant: { name: string; phone: string | null; timezone: string; address: string | null };
  order: {
    number: number;
    customerName: string;
    fulfillment: 'delivery' | 'pickup';
    readyAt: Date | null;
    dropoffEtaAt: Date | null;
    trackingUrl: string | null;
    reviewUrl: string | null;
    problem: { type: ProblemType; reason: string | null } | null;
  };
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  subject: string;
  heading: string;
  lines: string[];
  button: { label: string; url: string } | null;
}

const PROBLEMS: Record<ProblemType, { subject: string; heading: string; line: string }> = {
  rejected: {
    subject: 'couldn’t take your order',
    heading: 'Your order wasn’t accepted',
    line: 'Sorry, we couldn’t take your order this time.',
  },
  cancelled: {
    subject: 'your order was cancelled',
    heading: 'Your order was cancelled',
    line: 'Your order has been cancelled.',
  },
  failed: {
    subject: 'we couldn’t deliver your order',
    heading: 'We couldn’t deliver your order',
    line: 'Sorry, your order couldn’t be delivered.',
  },
};

function copyFor({ kind, restaurant, order }: EmailContent): Copy {
  const time = (at: Date) =>
    new Intl.DateTimeFormat('en', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: restaurant.timezone,
    }).format(at);
  const number = `#${order.number}`;
  const track = (label: string) => (order.trackingUrl ? { label, url: order.trackingUrl } : null);

  switch (kind) {
    case 'order_accepted':
      return {
        subject: `${restaurant.name} is preparing your order ${number}`,
        heading: 'Your order is accepted',
        lines: [
          `${restaurant.name} is preparing your order ${number}.`,
          ...(order.readyAt
            ? [
                order.fulfillment === 'pickup'
                  ? `It should be ready to collect around ${time(order.readyAt)}. We’ll email you when it is.`
                  : `It should leave the kitchen around ${time(order.readyAt)}. Follow it live from there.`,
              ]
            : []),
        ],
        button: track('Track your order'),
      };
    case 'order_ready':
      return {
        subject: `Your order ${number} is ready to collect`,
        heading: 'Ready to collect',
        lines: [
          `Your order ${number} is ready at ${restaurant.name}.`,
          ...(restaurant.address ? [`Collect it from ${restaurant.address}.`] : []),
        ],
        button: null,
      };
    case 'on_the_way':
      return {
        subject: `Your order ${number} is on the way`,
        heading: 'On the way',
        lines: [
          `Your order from ${restaurant.name} has left the kitchen.`,
          ...(order.dropoffEtaAt
            ? [`It should reach you around ${time(order.dropoffEtaAt)}.`]
            : []),
        ],
        button: track('See it on the map'),
      };
    case 'delivered':
      return {
        subject: `Your order ${number} has been delivered`,
        heading: 'Delivered',
        lines: [`Your order from ${restaurant.name} has been delivered. Enjoy your meal!`],
        button: order.reviewUrl ? { label: 'Rate your order', url: order.reviewUrl } : null,
      };
    case 'order_problem': {
      const problem = PROBLEMS[order.problem?.type ?? 'cancelled'];
      return {
        subject: `${restaurant.name}: ${problem.subject} (${number})`,
        heading: problem.heading,
        lines: [
          problem.line,
          ...(order.problem?.reason ? [`Reason: ${order.problem.reason}`] : []),
        ],
        button: null,
      };
    }
  }
}

export const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Black or white, whichever reads better on `hex` (WCAG relative luminance). */
export function textOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? '#ffffff' : '#000000';
}

/** A paragraph. */
export const p = (line: string) =>
  `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${escape(line)}</p>`;

export const buttonHtml = (button: { label: string; url: string }, accent: string) =>
  `<p style="margin:24px 0"><a href="${escape(button.url)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:${accent};color:${textOn(accent)};font-size:16px;font-weight:600;text-decoration:none">${escape(button.label)}</a></p>`;

/** The page every email shares. `brand` and `content` are HTML, the rest is plain text. */
export const layout = (email: {
  title: string;
  accent: string;
  brand: string;
  heading: string;
  content: string;
  footer: string;
}) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(email.title)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f6f1ea;color:#2b1b14;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;border-top:6px solid ${email.accent}">
<tr><td style="padding:28px 28px 0">${email.brand}</td></tr>
<tr><td style="padding:20px 28px 28px">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">${escape(email.heading)}</h1>
${email.content}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#5c463a">${escape(email.footer)}</p>
</td></tr></table>
</body>
</html>`;

export function renderEmail(content: EmailContent): RenderedEmail {
  const { restaurant, settings, order } = content;
  const copy = copyFor(content);
  const greeting = `Hi ${order.customerName.trim().split(/\s+/)[0] || 'there'},`;
  const help = restaurant.phone
    ? `Questions? Call ${restaurant.name} on ${restaurant.phone}.`
    : null;
  const closing = [settings.signature, help].filter((line): line is string => Boolean(line));

  const text = [
    greeting,
    '',
    ...copy.lines,
    ...(copy.button ? ['', `${copy.button.label}:`, copy.button.url] : []),
    ...(closing.length > 0 ? ['', ...closing] : []),
    '',
    'Sent by Dishpatch for ' + restaurant.name,
  ].join('\n');

  const accent = settings.accentColor;
  const brand = settings.logoUrl
    ? `<img src="${escape(settings.logoUrl)}" alt="${escape(restaurant.name)}" height="48" style="display:block;height:48px;max-width:240px;border:0">`
    : `<span style="font-size:20px;font-weight:700">${escape(restaurant.name)}</span>`;
  const button = copy.button ? buttonHtml(copy.button, accent) : '';
  const html = layout({
    title: copy.subject,
    accent,
    brand,
    heading: copy.heading,
    content: `${p(greeting)}${copy.lines.map(p).join('')}${button}
${closing.map((line) => `<p style="margin:12px 0 0;font-size:14px;line-height:1.5;color:#5c463a">${escape(line)}</p>`).join('')}`,
    footer: `Sent by Dishpatch for ${restaurant.name}`,
  });
  return { subject: copy.subject.replace(/\s+/g, ' '), text, html };
}
