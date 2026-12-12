import type { AdminLevel, AuditLogItem, AuditLogResponse, StaffMember } from '@jeeker/shared';

import type { Db } from '../db';
import {
  auditDetails,
  encodeCursor,
  type AdminAuditRepository,
  type AdminLevelOutcome,
  type AuditLogQuery,
} from './audit.repository';

interface Row {
  kind: 'admin' | 'money';
  id: string;
  created_at: string;
  action: string | null;
  actor_first_name: string | null;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  type: 'hold' | 'release' | 'fee' | 'refund' | null;
  amount_cents: string | null;
  currency: string | null;
}

// Errors raised by public.set_admin_level, by SQLSTATE (the API sanitises messages away).
const outcomes: Record<string, AdminLevelOutcome> = {
  '42501': 'forbidden',
  JK001: 'own_row',
  P0002: 'not_found',
  JK002: 'not_staff_account',
};

export class PostgresAdminAuditRepository implements AdminAuditRepository {
  constructor(private readonly db: Db) {}

  listLog(actorId: string, { cursor, targetType, limit }: AuditLogQuery) {
    return this.db.asUser(actorId, async (tx): Promise<AuditLogResponse> => {
      // ponytail: unions both tables, then sorts. Push the cursor into each branch if either grows large.
      const { rows } = await tx.query<Row>(
        `select x.kind, x.id, x.action, x.actor_first_name, x.target_type, x.target_id, x.details,
                x.type, x.amount_cents, x.currency,
                to_char(x.ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at
           from (
             select 'admin'::text as kind, l.id, l.created_at as ts, l.action, u.first_name as actor_first_name,
                    l.target_type, l.target_id, l.details, null::text as type, null::bigint as amount_cents,
                    null::text as currency
               from public.audit_log l
               left join public.users u on u.id = l.actor_id
             union all
             select 'money', e.id, e.created_at, null, null, 'booking', e.booking_id, null::jsonb,
                    e.type::text, e.amount_cents, e.currency::text
               from public.ledger_entries e
           ) x
          where ($1::text is null or x.target_type = $1)
            and ($2::timestamptz is null or (x.ts, x.id) < ($2::timestamptz, $3::uuid))
          order by x.ts desc, x.id desc
          limit $4`,
        [targetType ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        entries: page.map((row): AuditLogItem =>
          row.kind === 'admin'
            ? {
                kind: 'admin',
                id: row.id,
                action: row.action!,
                actorFirstName: row.actor_first_name,
                targetType: row.target_type,
                targetId: row.target_id,
                details: auditDetails(row.details),
                createdAt: row.created_at,
              }
            : {
                kind: 'money',
                id: row.id,
                type: row.type!,
                amountCents: Number(row.amount_cents),
                currency: row.currency!,
                bookingId: row.target_id,
                createdAt: row.created_at,
              },
        ),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({ createdAt: last.created_at, id: last.id })
            : null,
      };
    });
  }

  listStaff(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        first_name: string | null;
        admin_level: AdminLevel;
      }>(
        `select id, first_name, admin_level from public.users
          where admin_level is not null order by first_name nulls last, id`,
      );
      return rows.map((row): StaffMember => ({
        id: row.id,
        firstName: row.first_name,
        level: row.admin_level,
      }));
    });
  }

  async setLevel(
    actorId: string,
    targetId: string,
    level: AdminLevel | null,
  ): Promise<AdminLevelOutcome> {
    try {
      await this.db.asUser(actorId, (tx) =>
        tx.query('select public.set_admin_level($1::uuid, $2::public.admin_level)', [
          targetId,
          level,
        ]),
      );
      return 'ok';
    } catch (error) {
      const outcome = outcomes[(error as { code?: string }).code ?? ''];
      if (outcome) return outcome;
      throw error;
    }
  }
}
