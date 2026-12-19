import {
  ADMIN_MATRIX,
  APP_MATRIX,
  PERMISSIONS,
  READ_ONLY_PERMISSIONS,
  type AdminLevel,
  type Permission,
  type Scope,
  type UserType,
} from './matrix';

/** What `can` needs to know about the caller. No payout details, only whether one exists. */
export interface PermissionUser {
  id: string;
  types: readonly UserType[];
  idVerified: boolean;
  hasPayoutAccount: boolean;
  adminLevel: AdminLevel | null;
  suspended: boolean;
}

/** The record being acted on. The caller sets the owner id explicitly; `can` never guesses it. */
export interface PermissionRecord {
  ownerId?: string;
  /** Other people on the record, such as both sides of a booking. */
  partyIds?: readonly string[];
}

export type AppLevel = 1 | 2 | 3;

export function getLevel(user: PermissionUser): AppLevel {
  // Level 3 is for workers only (docs/permissions.md level table).
  if (user.idVerified && user.hasPayoutAccount && user.types.includes('worker')) return 3;
  return user.idVerified ? 2 : 1;
}

function involves(user: PermissionUser, record: PermissionRecord | undefined): boolean {
  return !!record && (record.ownerId === user.id || !!record.partyIds?.includes(user.id));
}

const RANK: Record<Scope, number> = { no: 0, own: 1, yes: 2 };

function widest(a: Scope, b: Scope): Scope {
  return RANK[a] >= RANK[b] ? a : b;
}

/** The matrix scope for this user, before any record is looked at. Types combine to the widest scope. */
export function scopeFor(user: PermissionUser, permission: Permission): Scope {
  if (!PERMISSIONS.includes(permission)) return 'no';
  if ((permission === 'reports.create' || permission === 'users.block') && user.types.length === 0) return 'yes';
  if (user.types.length === 0 && (permission === 'support.requests.create' || permission === 'support.requests.read')) return 'own';
  if (Object.hasOwn(ADMIN_MATRIX, permission)) {
    if (!user.adminLevel) return 'no';
    return ADMIN_MATRIX[permission as keyof typeof ADMIN_MATRIX]?.[user.adminLevel] ?? 'no';
  }
  const row = APP_MATRIX[permission as keyof typeof APP_MATRIX];
  if (!row) return 'no';
  const level = getLevel(user);
  let scope: Scope = 'no';
  if (user.types.includes('client')) scope = widest(scope, row.client[Math.min(level, 2) - 1] ?? 'no');
  if (user.types.includes('worker')) scope = widest(scope, row.worker[level - 1] ?? 'no');
  return scope;
}

/**
 * Deny by default. `access: 'read'` marks a read-only use of `account.manage`
 * (GET /v1/me); it has no effect on any other permission. An admin-only account may read
 * its own account that way too. A suspended user may read their own data only.
 * A user with no type yet (S-04, first sign-in) may read and save their own account (basic
 * details, S-05) and pick their first types with `roles.switch`. Once they hold a type the matrix applies.
 */
/** A new app user with no type yet. Admin-only (staff) accounts never pick types themselves. */
function isFirstPick(user: PermissionUser): boolean {
  return user.types.length === 0 && !user.adminLevel && !user.suspended;
}

type SchedulerPermission = 'tasks.reconcile' | 'tasks.email_outbox';

export function can(
  user: PermissionUser | { service: 'scheduler'; authenticated: boolean } | { service: 'visitor' },
  permission: Permission | SchedulerPermission | 'auth.sign_in',
  record?: PermissionRecord,
  access: 'read' | 'write' | 'remove_device' = 'write',
): boolean {
  if (permission === 'auth.sign_in') return 'service' in user && user.service === 'visitor';
  if (permission === 'tasks.reconcile' || permission === 'tasks.email_outbox') {
    return 'service' in user && user.service === 'scheduler' && user.authenticated;
  }
  if ('service' in user) return false;
  if (permission === 'account.phone') return !user.suspended && record?.ownerId === user.id;
  // Device cleanup stays available during suspension without granting any account reads or writes.
  if (access === 'remove_device') return permission === 'account.manage' && involves(user, record);
  if (permission === 'account.manage' && access === 'read' && user.adminLevel && involves(user, record)) return true;
  const firstPick = permission === 'roles.switch' || permission === 'account.manage';
  if (firstPick && isFirstPick(user) && involves(user, record)) return true;
  const scope = scopeFor(user, permission);
  if (scope === 'no') return false;
  if (user.suspended) {
    const reads = READ_ONLY_PERMISSIONS.has(permission) || (access === 'read' && permission === 'account.manage');
    return reads && involves(user, record);
  }
  if (Object.hasOwn(ADMIN_MATRIX, permission)) {
    // Conflict of interest: an admin cannot act on a record that involves them.
    return !involves(user, record);
  }
  if (permission === 'users.block') return record?.ownerId === user.id;
  return scope === 'yes' || involves(user, record);
}

export type DenialReason = 'id_not_verified' | 'permission_denied';

/**
 * Why a refused `can()` was refused. `id_not_verified` when the same user would pass once ID verified
 * (level 2), so the app can send them to S-06. Everything else is `permission_denied`.
 */
export function denialReason(
  user: PermissionUser,
  permission: Permission,
  record?: PermissionRecord,
  access: 'read' | 'write' | 'remove_device' = 'write',
): DenialReason {
  if (user.idVerified || user.suspended || can(user, permission, record, access)) return 'permission_denied';
  return can({ ...user, idVerified: true, hasPayoutAccount: false }, permission, record, access)
    ? 'id_not_verified'
    : 'permission_denied';
}

/** Every permission with the scope the caller holds, as returned by GET /v1/me. */
export function permissionsFor(user: PermissionUser): Record<Permission, Scope> {
  const out = {} as Record<Permission, Scope>;
  for (const permission of PERMISSIONS) {
    const scope = scopeFor(user, permission);
    // A suspended user holds only the read permissions, and only on their own records.
    out[permission] = permission === 'account.phone' && !user.suspended ? 'own'
      : (permission === 'roles.switch' || permission === 'account.manage') && isFirstPick(user)
      ? 'own'
      : !user.suspended
      ? scope
      : scope !== 'no' && READ_ONLY_PERMISSIONS.has(permission)
        ? 'own'
        : 'no';
  }
  return out;
}
