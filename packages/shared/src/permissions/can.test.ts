import { describe, expect, test } from 'vitest';

import {
  APP_MATRIX,
  ADMIN_MATRIX,
  APP_PERMISSIONS,
  ADMIN_PERMISSIONS,
  ADMIN_LEVELS,
  can,
  denialReason,
  getLevel,
  isPermitted,
  permissionsFor,
  type AppPermission,
  type Permission,
  type PermissionUser,
  type Scope,
} from '..';

const me = 'user-1';
const other = 'user-2';

function user(overrides: Partial<PermissionUser> = {}): PermissionUser {
  return {
    id: me,
    types: ['client'],
    idVerified: false,
    hasPayoutAccount: false,
    adminLevel: null,
    suspended: false,
    ...overrides,
  };
}

const ownRecord = { ownerId: me };
const otherRecord = { ownerId: other };

// [label, user overrides, matrix row key]
const columns = [
  ['client L1', { types: ['client'] }, (r: (typeof APP_MATRIX)[AppPermission]) => r.client[0]],
  ['client L2', { types: ['client'], idVerified: true }, (r: (typeof APP_MATRIX)[AppPermission]) => r.client[1]],
  ['worker L1', { types: ['worker'] }, (r: (typeof APP_MATRIX)[AppPermission]) => r.worker[0]],
  ['worker L2', { types: ['worker'], idVerified: true }, (r: (typeof APP_MATRIX)[AppPermission]) => r.worker[1]],
  [
    'worker L3',
    { types: ['worker'], idVerified: true, hasPayoutAccount: true },
    (r: (typeof APP_MATRIX)[AppPermission]) => r.worker[2],
  ],
] as const;

describe.each(columns)('app matrix, %s', (_label, overrides, pick) => {
  test.each(APP_PERMISSIONS.map((p) => [p] as const))('%s', (permission) => {
    const u = user({ ...overrides });
    const scope: Scope = pick(APP_MATRIX[permission]);
    expect(can(u, permission, ownRecord)).toBe(scope !== 'no'); // own-record allow
    const unrestricted = scope === 'yes' && permission !== 'users.block';
    expect(can(u, permission, otherRecord)).toBe(unrestricted);
    expect(can(u, permission)).toBe(unrestricted);
  });
});

describe.each(ADMIN_LEVELS)('admin matrix, %s', (level) => {
  test.each(ADMIN_PERMISSIONS.map((p) => [p] as const))('%s', (permission) => {
    const u = user({ types: [], adminLevel: level });
    const allowed = ADMIN_MATRIX[permission][level] === 'yes';
    expect(can(u, permission, otherRecord)).toBe(allowed);
    expect(can(u, permission)).toBe(allowed);
    expect(can(u, permission, ownRecord)).toBe(false); // conflict of interest
    expect(can(u, permission, { ownerId: other, partyIds: [me] })).toBe(false);
  });
});

describe('rules', () => {
  test('active admin-only and role-less accounts can manage only their own blocks', () => {
    for (const adminLevel of [null, ...ADMIN_LEVELS]) {
      const actor = user({ types: [], adminLevel });
      expect(permissionsFor(actor)['users.block']).toBe('yes');
      expect(can(actor, 'users.block', ownRecord)).toBe(true);
      expect(can(actor, 'users.block', otherRecord)).toBe(false);
      expect(can({ ...actor, suspended: true }, 'users.block', ownRecord)).toBe(false);
    }
  });

  test('unknown permission is denied', () => {
    expect(can(user({ idVerified: true }), 'jobs.fly' as Permission, ownRecord)).toBe(false);
    expect(can(user({ adminLevel: 'super_admin' }), 'admin.nothing' as Permission)).toBe(false);
  });

  test('a user with no type or admin level can manage their own account, pick a role, report, block and contact support', () => {
    const u = user({ types: [] });
    expect(PERMISSIONS_HELD(u)).toEqual(['account.manage', 'account.phone', 'roles.switch', 'users.block', 'support.requests.create', 'support.requests.read', 'reports.create']);
    expect(can(user({ types: [], suspended: true }), 'reports.create')).toBe(false);
  });

  test('active accounts can link their own phone before choosing a role', () => {
    for (const adminLevel of [null, ...ADMIN_LEVELS]) {
      const actor = user({ types: [], adminLevel });
      expect(can(actor, 'account.phone', ownRecord)).toBe(true);
      expect(can(actor, 'account.phone', otherRecord)).toBe(false);
      expect(can(actor, 'account.phone')).toBe(false);
      expect(can({ ...actor, suspended: true }, 'account.phone', ownRecord)).toBe(false);
    }
  });

  test('saving basic details (account.manage, write) follows the matrix and stays deny-by-default', () => {
    const held = user({ types: ['client'] });
    expect(can(held, 'account.manage', ownRecord)).toBe(true);
    expect(can(held, 'account.manage', otherRecord)).toBe(false);
    expect(can(held, 'account.manage')).toBe(false);
    const fresh = user({ types: [] }); // first sign-in, no type yet
    expect(can(fresh, 'account.manage', ownRecord)).toBe(true);
    expect(can(fresh, 'account.manage', otherRecord)).toBe(false);
    expect(can(fresh, 'account.manage')).toBe(false);
    expect(can(user({ types: [], adminLevel: 'support' }), 'account.manage', ownRecord)).toBe(false);
    expect(can(user({ types: ['worker'], suspended: true }), 'account.manage', ownRecord)).toBe(false);
  });

  test('admin permission without an admin level is denied', () => {
    expect(can(user({ idVerified: true }), 'admin.users.view')).toBe(false);
  });

  test('applications.create requires a worker with ID verification', () => {
    expect(can(user({ types: ['worker'], idVerified: false }), 'applications.create')).toBe(false);
    expect(can(user({ types: ['worker'], idVerified: true }), 'applications.create')).toBe(true);
  });

  test('client and worker combine to the widest scope', () => {
    const u = user({ types: ['client', 'worker'], idVerified: true });
    expect(can(u, 'jobs.post', ownRecord)).toBe(true);
    expect(can(u, 'applications.create', otherRecord)).toBe(true);
    expect(can(u, 'jobs.browse')).toBe(true);
    expect(can(u, 'payouts.receive', ownRecord)).toBe(false); // still level 2
  });

  test('both parties of a booking pass an own check', () => {
    const u = user({ types: ['worker'], idVerified: true });
    expect(can(u, 'bookings.view', { ownerId: other, partyIds: [me] })).toBe(true);
  });

  test('level 3 needs a worker with a payout account', () => {
    expect(getLevel(user({ idVerified: true, hasPayoutAccount: true }))).toBe(2); // client only
    expect(getLevel(user({ types: ['worker'], hasPayoutAccount: true }))).toBe(1); // not verified
    expect(getLevel(user({ types: ['worker'], idVerified: true, hasPayoutAccount: true }))).toBe(3);
  });

  describe('suspended', () => {
    const suspended = user({ types: ['client', 'worker'], idVerified: true, suspended: true });

    test('every write is refused, own record or not', () => {
      for (const p of ['jobs.post', 'account.manage', 'reports.create', 'roles.switch'] as const) {
        expect(can(suspended, p, ownRecord)).toBe(false);
        expect(can(suspended, p, ownRecord, 'write')).toBe(false);
      }
    });

    test('own data may be read, other records may not', () => {
      expect(can(suspended, 'bookings.view', ownRecord)).toBe(true);
      expect(can(suspended, 'bookings.view', otherRecord)).toBe(false);
      expect(can(suspended, 'profiles.view')).toBe(false);
      expect(can(suspended, 'account.manage', ownRecord, 'read')).toBe(true);
      expect(can(suspended, 'account.manage', otherRecord, 'read')).toBe(false);
    });

    test("access 'read' only widens account.manage", () => {
      expect(can(suspended, 'jobs.post', ownRecord, 'read')).toBe(false);
      expect(can(suspended, 'reports.create', ownRecord, 'read')).toBe(false);
    });

    test('a read still needs the matrix to allow it', () => {
      expect(can({ ...suspended, types: ['client'], idVerified: false }, 'jobs.browse', ownRecord)).toBe(false);
    });

    test('permission list shows only own reads', () => {
      const list = permissionsFor(suspended);
      expect(list['bookings.view']).toBe('own');
      expect(list['jobs.post']).toBe('no');
      expect(list['reports.create']).toBe('no');
    });
  });
});

describe('admin-only account reading itself', () => {
  test('may read its own account through account.manage, nothing more', () => {
    const admin = user({ types: [], adminLevel: 'moderator' });
    expect(can(admin, 'account.manage', { ownerId: me }, 'read')).toBe(true);
    expect(can(admin, 'account.manage', { ownerId: other }, 'read')).toBe(false);
    expect(can(admin, 'account.manage', { ownerId: me })).toBe(false);
    expect(can(admin, 'jobs.post', { ownerId: me }, 'read')).toBe(false);
  });
});

describe('permissionsFor and isPermitted', () => {
  test('lists the combined scopes', () => {
    const list = permissionsFor(user({ types: ['client', 'worker'], idVerified: true }));
    expect(list['jobs.post']).toBe('own');
    expect(list['applications.create']).toBe('yes');
    expect(list['payouts.receive']).toBe('no');
    expect(list['admin.users.view']).toBe('no');
  });

  test('isPermitted hides what the list refuses or omits', () => {
    const body = { permissions: { 'jobs.post': 'own', 'payouts.receive': 'no' } } as const;
    expect(isPermitted(body, 'jobs.post')).toBe(true);
    expect(isPermitted(body, 'payouts.receive')).toBe(false);
    expect(isPermitted(body, 'chat.use')).toBe(false);
    expect(isPermitted(undefined, 'jobs.post')).toBe(false);
  });
});

function PERMISSIONS_HELD(u: PermissionUser): Permission[] {
  return Object.entries(permissionsFor(u))
    .filter(([, scope]) => scope !== 'no')
    .map(([p]) => p as Permission);
}

describe('user with no type yet', () => {
  const fresh = user({ types: [] });
  test('may read own account and pick types, on their own record only', () => {
    expect(can(fresh, 'account.manage', { ownerId: me }, 'read')).toBe(true);
    expect(can(fresh, 'roles.switch', { ownerId: me })).toBe(true);
    expect(can(fresh, 'roles.switch', { ownerId: other })).toBe(false);
    expect(can(fresh, 'roles.switch')).toBe(false);
  });
  test('gets nothing else beyond their own account', () => {
    expect(can(fresh, 'account.manage', { ownerId: me })).toBe(true); // S-05 basic details
    expect(can(fresh, 'jobs.post', { ownerId: me })).toBe(false);
  });
  test('suspended may not pick types or read', () => {
    const s = { ...fresh, suspended: true };
    expect(can(s, 'roles.switch', { ownerId: me })).toBe(false);
    expect(can(s, 'account.manage', { ownerId: me }, 'read')).toBe(false);
    expect(can(s, 'account.manage', { ownerId: me }, 'remove_device')).toBe(true);
    expect(can(s, 'account.manage', { ownerId: other }, 'remove_device')).toBe(false);
  });
  test('admin-only staff accounts may not pick app types', () => {
    const staff = user({ types: [], adminLevel: 'moderator' });
    expect(can(staff, 'roles.switch', { ownerId: me })).toBe(false);
    expect(permissionsFor(staff)['roles.switch']).toBe('no');
  });
  test('the permissions list offers roles.switch to match can()', () => {
    expect(permissionsFor(fresh)['roles.switch']).toBe('own');
  });
});

describe('denialReason', () => {
  const rec = { ownerId: me, partyIds: [me] };
  const appPermissions = Object.keys(APP_MATRIX) as AppPermission[];

  test('is id_not_verified exactly when level 2 of the same type would be allowed', () => {
    for (const type of ['client', 'worker'] as const) {
      for (const permission of appPermissions) {
        const l1 = user({ types: [type] });
        const l2 = user({ types: [type], idVerified: true });
        const expected = !can(l1, permission, rec) && can(l2, permission, rec) ? 'id_not_verified' : 'permission_denied';
        expect(denialReason(l1, permission, rec), `${type} ${permission}`).toBe(expected);
      }
    }
  });

  test('covers the transacting permissions', () => {
    const client = user();
    expect(denialReason(client, 'jobs.post', rec)).toBe('id_not_verified');
    expect(denialReason(client, 'bookings.hire', rec)).toBe('id_not_verified');
    expect(denialReason(user({ types: ['worker'] }), 'applications.create', rec)).toBe('id_not_verified');
    expect(denialReason(client, 'chat.use', rec)).toBe('id_not_verified');
  });

  test('verified, suspended and admin refusals stay permission_denied', () => {
    expect(denialReason(user({ idVerified: true }), 'admin.cases.view', rec)).toBe('permission_denied');
    expect(denialReason(user({ suspended: true }), 'jobs.post', rec)).toBe('permission_denied');
    expect(denialReason(user({ types: ['worker'] }), 'jobs.post', rec)).toBe('permission_denied');
  });
});
