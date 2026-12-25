import type { Express } from 'express';
import { adminRoutes } from './admin.routes.js';
import { branchesRoutes } from './branches/branches.routes.js';
import { createBranchesService } from './branches/branches.service.js';
import type { OrganizationDeps } from './deps.js';
import { createBranchDirectory } from './directory.js';
import { internalRoutes } from './internal.routes.js';
import { organizationsRoutes } from './organizations/organizations.routes.js';
import { createOrganizationsService } from './organizations/organizations.service.js';
import { invitationsRoutes } from './team/invitations.routes.js';
import { createInvitationsService } from './team/invitations.service.js';
import { membersRoutes } from './team/members.routes.js';
import { createMembersService } from './team/members.service.js';

export type { MembershipCache, OrganizationDeps } from './deps.js';

export {
  createBranchDirectory,
  createOrganizationDirectory,
  type BranchDirectory,
  type BranchInfo,
  type ListedBranch,
} from './directory.js';

/** The organization module's use cases, for routes and (later) event consumers. */
export function createOrganizationServices(deps: OrganizationDeps) {
  return {
    directory: createBranchDirectory(deps.db),
    paymentAccountOf: deps.billing.paymentAccountOf,
    organizations: createOrganizationsService(deps),
    branches: createBranchesService(deps),
    members: createMembersService(deps),
    invitations: createInvitationsService(deps),
  };
}

export type OrganizationServices = ReturnType<typeof createOrganizationServices>;

/** Organizations, branches and service hours, members, invitations. */
export function mountOrganizationModule(app: Express, services: OrganizationServices) {
  app.use(organizationsRoutes(services.organizations));
  app.use(branchesRoutes(services.branches));
  app.use(membersRoutes(services.members));
  app.use(invitationsRoutes(services.invitations));
  app.use('/admin', adminRoutes(services.organizations));
  // Service-to-service only: the gateway never forwards /internal paths.
  app.use('/internal', internalRoutes(services));
}
