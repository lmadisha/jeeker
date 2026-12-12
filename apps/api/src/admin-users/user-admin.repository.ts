import type { AdminUserDetail, AdminUserSummary } from '@jeeker/shared';

export type SuspendOutcome = 'ok' | 'not_found' | 'own_row' | 'staff_target' | 'forbidden' | 'invalid';

/** Exactly one of the two: an exact E.164 phone number, or a name prefix. */
export type UserSearch = { phone: string } | { prefix: string };

/**
 * The staff view of accounts (A-07). Every call runs as the signed-in staff member. Rows leave this
 * interface already shaped for staff: masked phone, last initial, counts. No date of birth, ID document,
 * storage path or bank detail is ever in them.
 */
export interface AdminUserRepository {
  search(actorId: string, query: UserSearch): Promise<AdminUserSummary[]>;
  get(actorId: string, id: string): Promise<AdminUserDetail | null>;
  /**
   * Suspend or restore and write the audit entry in one transaction (public.set_user_suspended()).
   * Setting the state an account is already in succeeds and writes nothing.
   */
  setSuspended(actorId: string, targetId: string, suspend: boolean, reason?: string): Promise<SuspendOutcome>;
}
