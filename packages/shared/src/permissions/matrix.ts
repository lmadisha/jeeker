// The permission matrix from docs/permissions.md. Change who may do what here and in that doc only.

export const USER_TYPES = ['client', 'worker'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const ADMIN_LEVELS = ['support', 'moderator', 'finance', 'super_admin'] as const;
export type AdminLevel = (typeof ADMIN_LEVELS)[number];

/** `yes` = allowed, `own` = allowed on the user's own records or bookings they are part of, `no` = refused. */
export type Scope = 'yes' | 'own' | 'no';

const Y = 'yes';
const O = 'own';
const N = 'no';

// Columns: Client L1, Client L2, Worker L1, Worker L2, Worker L3.
const APP_ROWS = [
  ['account.manage', O, O, O, O, O],
  ['account.phone', O, O, O, O, O],
  ['account.verify_id', Y, Y, Y, Y, Y],
  ['roles.switch', Y, Y, Y, Y, Y],
  ['users.block', Y, Y, Y, Y, Y],
  ['support.requests.create', O, O, O, O, O],
  ['support.requests.read', O, O, O, O, O],
  ['reports.create', Y, Y, Y, Y, Y],
  ['profiles.view', Y, Y, Y, Y, Y],
  ['jobs.browse', N, N, Y, Y, Y],
  ['recommendations.view', N, N, Y, Y, Y],
  ['offerings.manage', N, N, O, O, O],
  ['certificates.submit', N, N, O, O, O],
  ['applications.create', N, N, N, Y, Y],
  ['applications.view', N, N, O, O, O],
  ['applications.withdraw', N, N, N, O, O],
  ['payout_account.manage', N, N, N, O, O],
  ['bookings.mark_done', N, N, N, O, O],
  ['payouts.receive', N, N, N, N, O],
  ['jobs.post', N, O, N, N, N],
  ['applicants.review', N, O, N, N, N],
  ['bookings.hire', N, O, N, N, N],
  ['bookings.confirm', N, O, N, N, N],
  ['bookings.view', N, O, N, O, O],
  ['bookings.cancel', N, O, N, O, O],
  ['disputes.raise', N, O, N, O, O],
  ['reviews.create', N, O, N, O, O],
  ['chat.use', N, O, N, O, O],
] as const satisfies readonly (readonly [string, Scope, Scope, Scope, Scope, Scope])[];

// Columns: Support, Moderator, Finance, Super admin.
const ADMIN_ROWS = [
  ['admin.users.view', Y, Y, Y, Y],
  ['admin.cases.view', Y, Y, Y, Y],
  ['admin.verifications.decide', N, Y, N, Y],
  ['admin.certificates.decide', N, Y, N, Y],
  ['admin.jobs.decide', N, Y, N, Y],
  ['support.requests.manage', Y, Y, N, Y],
  ['admin.reports.decide', N, Y, N, Y],
  ['admin.users.suspend', N, Y, N, Y],
  ['admin.disputes.resolve', N, N, Y, Y],
  ['admin.ledger.view', N, N, Y, Y],
  ['admin.payments.retry', N, N, Y, Y],
  ['admin.categories.manage', N, N, N, Y],
  ['admin.levels.assign', N, N, N, Y],
  ['admin.audit.view', N, N, N, Y],
] as const satisfies readonly (readonly [string, Scope, Scope, Scope, Scope])[];

export type AppPermission = (typeof APP_ROWS)[number][0];
export type AdminPermission = (typeof ADMIN_ROWS)[number][0];
export type Permission = AppPermission | AdminPermission;

export const APP_PERMISSIONS = APP_ROWS.map((row) => row[0]) as readonly AppPermission[];
export const ADMIN_PERMISSIONS = ADMIN_ROWS.map((row) => row[0]) as readonly AdminPermission[];
export const PERMISSIONS = [...APP_PERMISSIONS, ...ADMIN_PERMISSIONS] as readonly Permission[];

/** App scope by permission, type and level. Clients have levels 1 and 2 only. */
export const APP_MATRIX: Readonly<
  Record<AppPermission, { client: readonly [Scope, Scope]; worker: readonly [Scope, Scope, Scope] }>
> = Object.fromEntries(
  APP_ROWS.map(([name, c1, c2, w1, w2, w3]) => [name, { client: [c1, c2], worker: [w1, w2, w3] }]),
) as never;

/** Admin scope by permission and admin level. Admin permissions are never `own`. */
export const ADMIN_MATRIX: Readonly<Record<AdminPermission, Readonly<Record<AdminLevel, Scope>>>> =
  Object.fromEntries(
    ADMIN_ROWS.map(([name, support, moderator, finance, superAdmin]) => [
      name,
      { support, moderator, finance, super_admin: superAdmin },
    ]),
  ) as never;

/**
 * Permissions that only read. A suspended user keeps these on their own records
 * (docs/permissions.md: "can read their own data and nothing else").
 * `account.manage` is not here: it also edits, so callers reading the own account pass access 'read'.
 */
export const READ_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  'support.requests.read',
  'profiles.view',
  'jobs.browse',
  'recommendations.view',
  'applications.view',
  'bookings.view',
  'admin.users.view',
  'admin.cases.view',
  'admin.ledger.view',
  'admin.audit.view',
]);
