import type { Logger } from './logger.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Shown as the sender instead of the default name (the address stays the same). */
  fromName?: string;
  replyTo?: string;
}

export interface SentEmail {
  /** The provider's id, which its delivery webhooks refer to. Null when nothing was sent. */
  messageId: string | null;
}

export interface Mailer {
  send(email: Email): Promise<SentEmail | void>;
}

export interface MailerOptions {
  /** Brevo API key. Without one, emails are only logged. */
  brevoApiKey?: string;
  from: { email: string; name: string };
  logger: Logger;
  /**
   * Log the body of emails that are not sent (development: lets you click links locally).
   * Keep off in production: bodies hold sign-in links.
   */
  logUnsent?: boolean;
  fetchFn?: typeof fetch;
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Transactional email through Brevo, or the log when no API key is set. */
export function createMailer({
  brevoApiKey,
  from,
  logger,
  logUnsent = false,
  fetchFn = fetch,
}: MailerOptions): Mailer {
  return {
    async send(email) {
      if (!brevoApiKey) {
        logger.info(
          logUnsent
            ? { to: email.to, subject: email.subject, text: email.text }
            : { to: email.to, subject: email.subject },
          'Email not sent (no BREVO_API_KEY)',
        );
        return { messageId: null };
      }
      const response = await fetchFn(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': brevoApiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: email.fromName ? { ...from, name: email.fromName } : from,
          to: [{ email: email.to }],
          ...(email.replyTo ? { replyTo: { email: email.replyTo } } : {}),
          subject: email.subject,
          textContent: email.text,
          htmlContent:
            email.html ?? `<pre style="font-family:inherit">${escapeHtml(email.text)}</pre>`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`Brevo responded ${response.status}: ${await response.text()}`);
      }
      // The email is on its way whatever the body says: a bad one must not cause a resend.
      const body = (await response.json().catch(() => null)) as { messageId?: string } | null;
      return { messageId: body?.messageId ?? null };
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );
}
