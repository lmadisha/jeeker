import {
  getLevel, maskPhone, type AdminLevel, type AdminUserDetail, type AdminUserSummary,
} from '@jeeker/shared';

import type { Db } from '../db';
import type { AdminUserRepository, SuspendOutcome, UserSearch } from './user-admin.repository';

interface Row {
  id: string;
  first_name: string | null;
  surname: string | null;
  phone: string | null;
  is_client: boolean;
  is_worker: boolean;
  id_verified: boolean;
  admin_level: AdminLevel | null;
  suspended_at: Date | null;
  created_at: Date;
}

// Errors raised by public.set_user_suspended, by SQLSTATE (the API sanitises messages away).
const outcomes: Record<string, SuspendOutcome> = {
  '42501': 'forbidden',
  JK001: 'own_row',
  P0002: 'not_found',
  JK003: 'staff_target',
  '22023': 'invalid',
};

function summary(row: Row): AdminUserSummary {
  return {
    id: row.id,
    firstName: row.first_name,
    lastInitial: row.surname ? [...row.surname][0]!.toUpperCase() : null,
    maskedPhone: row.phone ? maskPhone(row.phone) : null,
    roles: [...(row.is_client ? ['client' as const] : []), ...(row.is_worker ? ['worker' as const] : [])],
    adminLevel: row.admin_level,
    suspended: row.suspended_at !== null,
  };
}

export class PostgresAdminUserRepository implements AdminUserRepository {
  constructor(private readonly db: Db) {}

  search(actorId: string, query: UserSearch) {
    return this.db.asUser(actorId, async (tx) => {
      const byPhone = 'phone' in query;
      const { rows } = await tx.query<Row>(
        'select * from public.admin_find_users(null, $1, $2)',
        // Small letters as JavaScript writes them: PostgreSQL gives ΝΙΚΟΣ another last letter than Νικος has.
        [byPhone ? query.phone : null, byPhone ? null : query.prefix.toLowerCase()],
      );
      return rows.map(summary);
    });
  }

  get(actorId: string, id: string) {
    return this.db.asUser(actorId, async (tx): Promise<AdminUserDetail | null> => {
      const { rows: [row] } = await tx.query<Row>('select * from public.admin_find_users($1, null, null)', [id]);
      if (!row) return null;
      const { rows: [h] } = await tx.query<Record<string, string | boolean>>(
        'select * from public.admin_user_history($1)', [id],
      );
      // No row: the caller is not an active admin. The route has already refused that.
      if (!h) return null;
      const base = summary(row);
      return {
        ...base,
        userLevel: getLevel({
          id, types: base.roles, idVerified: row.id_verified, hasPayoutAccount: h.has_payout_account === true,
          adminLevel: row.admin_level, suspended: base.suspended,
        }),
        idVerified: row.id_verified,
        suspendedAt: row.suspended_at?.toISOString() ?? null,
        createdAt: row.created_at.toISOString(),
        history: {
          jobsPosted: Number(h.jobs_posted),
          bookingsAsClient: Number(h.bookings_as_client),
          bookingsAsWorker: Number(h.bookings_as_worker),
          completedBookings: Number(h.completed_bookings),
          openDisputes: Number(h.open_disputes),
          reportsAgainst: Number(h.reports_against),
        },
      };
    });
  }

  async setSuspended(actorId: string, targetId: string, suspend: boolean, reason?: string) {
    try {
      await this.db.asUser(actorId, (tx) =>
        tx.query('select public.set_user_suspended($1::uuid, $2::boolean, $3::text)', [
          targetId, suspend, reason ?? null,
        ]),
      );
      return 'ok' as const;
    } catch (error) {
      const outcome = outcomes[(error as { code?: string }).code ?? ''];
      if (outcome) return outcome;
      throw error;
    }
  }
}
