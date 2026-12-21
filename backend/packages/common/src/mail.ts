import type { Logger } from './logger.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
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
        return;
      }
      const response = await fetchFn(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': brevoApiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: from,
          to: [{ email: email.to }],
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
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );
}
