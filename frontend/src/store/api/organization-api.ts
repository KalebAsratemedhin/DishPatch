import type {
  Branch,
  BranchBody,
  CreateOrganizationBody,
  Invitation,
  InvitationPreview,
  InviteBody,
  Member,
  MyOrganization,
  Organization,
  OrganizationOverview,
  ServiceHours,
  UpdateBranchBody,
  UpdateMemberBody,
} from '@dishpatch/contracts';
import { HEADERS } from '@dishpatch/contracts';
import { baseApi } from './base-api';

const scoped = (organizationId: string) => ({ [HEADERS.organizationId]: organizationId });

export const organizationApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listMyOrganizations: build.query<MyOrganization[], void>({
      query: () => '/merchant/organizations',
      providesTags: ['Organizations'],
    }),
    createOrganization: build.mutation<Organization, CreateOrganizationBody>({
      query: (body) => ({ url: '/merchant/organizations', method: 'POST', body }),
      invalidatesTags: ['Organizations'],
    }),
    updateOrganization: build.mutation<
      Organization,
      Partial<CreateOrganizationBody> & { listed?: boolean }
    >({
      query: (body) => ({ url: '/merchant/organizations/current', method: 'PATCH', body }),
      invalidatesTags: ['Organizations'],
    }),

    // Organization-scoped reads take the organization id: it keys the cache (so switching
    // organizations never shows another one's data) and is sent as x-organization-id.
    listBranches: build.query<Branch[], string>({
      query: (organizationId) => ({ url: '/merchant/branches', headers: scoped(organizationId) }),
      providesTags: (result) => [
        { type: 'Branches', id: 'LIST' },
        ...(result ?? []).map((b) => ({ type: 'Branches' as const, id: b.id })),
      ],
    }),
    getBranch: build.query<Branch, { organizationId: string; id: string }>({
      query: ({ organizationId, id }) => ({
        url: `/merchant/branches/${id}`,
        headers: scoped(organizationId),
      }),
      providesTags: (_r, _e, { id }) => [{ type: 'Branches', id }],
    }),
    /** `organizationId` sets the header explicitly (onboarding creates the org first). */
    createBranch: build.mutation<Branch, BranchBody & { organizationId?: string }>({
      query: ({ organizationId, ...body }) => ({
        url: '/merchant/branches',
        method: 'POST',
        body,
        headers: organizationId ? scoped(organizationId) : undefined,
      }),
      invalidatesTags: [{ type: 'Branches', id: 'LIST' }],
    }),
    updateBranch: build.mutation<Branch, { id: string; body: UpdateBranchBody }>({
      query: ({ id, body }) => ({ url: `/merchant/branches/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [
        { type: 'Branches', id },
        { type: 'Branches', id: 'LIST' },
      ],
    }),
    setServiceHours: build.mutation<Branch, { id: string; hours: ServiceHours }>({
      query: ({ id, hours }) => ({
        url: `/merchant/branches/${id}/service-hours`,
        method: 'PUT',
        body: hours,
      }),
      invalidatesTags: (_r, _e, { id }) => [
        { type: 'Branches', id },
        { type: 'Branches', id: 'LIST' },
      ],
    }),

    listMembers: build.query<Member[], string>({
      query: (organizationId) => ({ url: '/merchant/members', headers: scoped(organizationId) }),
      providesTags: ['Members'],
    }),
    updateMember: build.mutation<Member, { id: string; body: UpdateMemberBody }>({
      query: ({ id, body }) => ({ url: `/merchant/members/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Members', 'Organizations'],
    }),
    removeMember: build.mutation<void, string>({
      query: (id) => ({ url: `/merchant/members/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Members', 'Organizations'],
    }),

    listInvitations: build.query<Invitation[], string>({
      query: (organizationId) => ({
        url: '/merchant/invitations',
        headers: scoped(organizationId),
      }),
      providesTags: ['Invitations'],
    }),
    createInvitation: build.mutation<Invitation, InviteBody>({
      query: (body) => ({ url: '/merchant/invitations', method: 'POST', body }),
      invalidatesTags: ['Invitations'],
    }),
    revokeInvitation: build.mutation<void, string>({
      query: (id) => ({ url: `/merchant/invitations/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Invitations'],
    }),
    listAllOrganizations: build.query<OrganizationOverview[], void>({
      query: () => '/merchant/admin/organizations',
    }),
    lookupInvitation: build.query<InvitationPreview, string>({
      query: (token) => `/merchant/invitations/lookup/${encodeURIComponent(token)}`,
    }),
    acceptInvitation: build.mutation<{ organizationId: string }, string>({
      query: (token) => ({ url: '/merchant/invitations/accept', method: 'POST', body: { token } }),
      invalidatesTags: ['Organizations'],
    }),
  }),
});

export const {
  useListMyOrganizationsQuery,
  useCreateOrganizationMutation,
  useUpdateOrganizationMutation,
  useListBranchesQuery,
  useGetBranchQuery,
  useCreateBranchMutation,
  useUpdateBranchMutation,
  useSetServiceHoursMutation,
  useListMembersQuery,
  useUpdateMemberMutation,
  useRemoveMemberMutation,
  useListInvitationsQuery,
  useCreateInvitationMutation,
  useRevokeInvitationMutation,
  useLookupInvitationQuery,
  useListAllOrganizationsQuery,
  useAcceptInvitationMutation,
} = organizationApi;
