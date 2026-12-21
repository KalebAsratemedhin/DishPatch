import type { Actor } from '@dishpatch/contracts';
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import {
  canAccessBranch,
  requireOrgRole,
  requireScope,
  signActor,
  verifyActor,
  visibleBranchId,
} from '../src/index.js';

const secret = 'test-internal-token-123';

const user = (
  role: 'org_owner' | 'branch_manager' | 'branch_staff',
  branchId: string | null,
): Actor => ({
  kind: 'user',
  userId: 'u',
  sessionId: 's',
  email: 'a@example.com',
  name: 'A',
  emailVerified: true,
  platformRole: null,
  organization: { id: 'org', role, branchId },
});

const req = (actor: Actor) => ({ actor }) as Request;

describe('actor header', () => {
  it('round-trips a signed actor and rejects tampering', () => {
    const actor = user('org_owner', null);
    const { header, signature } = signActor(actor, secret);
    expect(verifyActor(header, signature, secret)).toEqual(actor);
    expect(verifyActor(header, signature, 'another-secret')).toBeNull();

    const tampered = Buffer.from(
      JSON.stringify({
        ...actor,
        organization: { id: 'other', role: 'org_owner', branchId: null },
      }),
    ).toString('base64url');
    expect(verifyActor(tampered, signature, secret)).toBeNull();
  });
});

describe('authorization helpers', () => {
  it('checks roles, with platform admins passing', () => {
    expect(() => requireOrgRole(req(user('branch_staff', 'b')), 'org_owner')).toThrow(/role/);
    expect(requireOrgRole(req(user('org_owner', null)), 'org_owner').organization.id).toBe('org');
    const admin: Actor = { ...user('branch_staff', 'b'), platformRole: 'platform_admin' } as Actor;
    expect(() => requireOrgRole(req(admin), 'org_owner')).not.toThrow();
  });

  it('limits managers and staff to their branch', () => {
    const manager = {
      actor: user('branch_manager', 'b1'),
      organization: user('branch_manager', 'b1').organization!,
    };
    expect(canAccessBranch(manager, 'b1')).toBe(true);
    expect(canAccessBranch(manager, 'b2')).toBe(false);
    expect(visibleBranchId(manager)).toBe('b1');
    const owner = {
      actor: user('org_owner', null),
      organization: user('org_owner', null).organization!,
    };
    expect(canAccessBranch(owner, 'b2')).toBe(true);
    expect(visibleBranchId(owner)).toBeUndefined();
  });

  it('checks API key scopes', () => {
    const key: Actor = {
      kind: 'api_key',
      apiKeyId: 'k',
      scopes: ['orders:read'],
      organization: { id: 'org', role: null, branchId: null },
    };
    expect(() => requireScope(req(key), 'branches:read')).toThrow(/scope/);
    expect(() => requireScope(req(key), 'orders:read')).not.toThrow();
    expect(() => requireOrgRole(req(key), 'org_owner')).toThrow();
  });
});
