import type { Email } from '@dishpatch/common';
import type { OrgRole } from '@dishpatch/contracts';

const ROLE_NAMES: Record<OrgRole, string> = {
  org_owner: 'an owner',
  branch_manager: 'a branch manager',
  branch_staff: 'a member of staff',
};

export function invitationEmail(input: {
  appUrl: string;
  to: string;
  inviterName: string;
  organizationName: string;
  role: OrgRole;
  branchName: string | null;
  token: string;
}): Email {
  const where = input.branchName ? ` at ${input.branchName}` : '';
  return {
    to: input.to,
    subject: `${input.inviterName} invited you to ${input.organizationName} on Dishpatch`,
    text: [
      'Hi,',
      '',
      `${input.inviterName} invited you to join ${input.organizationName} on Dishpatch as ${ROLE_NAMES[input.role]}${where}.`,
      '',
      'Accept the invitation:',
      `${input.appUrl.replace(/\/$/, '')}/invite/${encodeURIComponent(input.token)}`,
      '',
      'The link works for 7 days. Sign in or create an account with this email address to accept.',
    ].join('\n'),
  };
}
