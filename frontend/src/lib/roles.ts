import type { OrgRole, PlatformRole, UserProfile } from '@dishpatch/contracts';

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  org_owner: 'Owner',
  branch_manager: 'Branch manager',
  branch_staff: 'Staff',
};

/** What each role can do, in a line. */
export const ORG_ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  org_owner: 'Every branch, the team, billing and settings.',
  branch_manager: 'Runs one branch: its hours, menu and staff.',
  branch_staff: 'Takes and prepares orders at one branch.',
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  platform_admin: 'Platform admin',
  ops_dispatcher: 'Dispatcher',
  courier: 'Courier',
};

/** Where someone lands after signing in. */
export function homePathFor(user: UserProfile | null): string {
  if (user?.platformRole === 'platform_admin' || user?.platformRole === 'ops_dispatcher') {
    return '/ops';
  }
  if (user?.platformRole === 'courier') return '/courier';
  return '/dashboard';
}
