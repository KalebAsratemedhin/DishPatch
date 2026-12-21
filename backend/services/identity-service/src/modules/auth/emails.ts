import type { Email } from '@dishpatch/common';

const link = (appUrl: string, path: string, token: string) =>
  `${appUrl.replace(/\/$/, '')}${path}?token=${encodeURIComponent(token)}`;

export function verificationEmail(appUrl: string, to: string, name: string, token: string): Email {
  return {
    to,
    subject: 'Confirm your email for Dishpatch',
    text: [
      `Hi ${name},`,
      '',
      'Confirm your email address to finish setting up your Dishpatch account:',
      link(appUrl, '/verify-email', token),
      '',
      'The link works for 3 days. If you did not sign up, you can ignore this email.',
    ].join('\n'),
  };
}

export function passwordResetEmail(appUrl: string, to: string, name: string, token: string): Email {
  return {
    to,
    subject: 'Reset your Dishpatch password',
    text: [
      `Hi ${name},`,
      '',
      'Someone asked to reset the password for your Dishpatch account. To choose a new one:',
      link(appUrl, '/reset-password', token),
      '',
      'The link works for 1 hour. If it was not you, ignore this email: your password stays the same.',
    ].join('\n'),
  };
}
