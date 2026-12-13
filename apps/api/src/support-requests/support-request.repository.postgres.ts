import type { CreateSupportRequest, SupportRequest } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import type { SupportCloseResult, SupportCreateResult, SupportRequestRepository } from './support-request.repository';

const fields = `id, user_id as "userId", category, message, booking_id as "bookingId", status,
  created_at as "createdAt", closed_at as "closedAt", closed_by as "closedBy"`;

export class PostgresSupportRequestRepository implements SupportRequestRepository {
  constructor(private readonly db: Db) {}

  async create(userId: string, key: string, input: CreateSupportRequest): Promise<SupportCreateResult> {
    const { category, message, bookingId = null } = input;
    try {
      return await this.db.asUser(userId, async (tx) => {
        if (bookingId) {
          const { rowCount } = await tx.query(
            'select 1 from public.bookings where id = $1 and (client_id = $2 or worker_id = $2)', [bookingId, userId],
          );
          if (!rowCount) return 'not_found';
        }
        const { rows: [inserted] } = await tx.query<SupportRequest>(
          `insert into public.support_requests (user_id, request_key, category, message, booking_id)
           values ($1, $2, $3, $4, $5) on conflict (user_id, request_key) do nothing returning ${fields}`,
          [userId, key, category, message, bookingId],
        );
        if (inserted) return { request: inserted, replayed: false };

        const { rows: [saved] } = await tx.query<SupportRequest>(
          `select ${fields} from public.support_requests where user_id = $1 and request_key = $2`, [userId, key],
        );
        if (!saved) throw new Error('Conflicting support request disappeared');
        if (saved.category !== category || saved.message !== message || saved.bookingId !== bookingId) return 'idempotency_conflict';
        // Creation retries return the original response even if staff have since closed the request.
        return { request: { ...saved, status: 'open', closedAt: null, closedBy: null }, replayed: true };
      });
    } catch (error) {
      if (error instanceof DbError && error.constraint === 'support_requests_booking_id_fkey') return 'not_found';
      throw error;
    }
  }

  listMine(userId: string): Promise<SupportRequest[]> {
    return this.db.asUser(userId, async (tx) => (await tx.query<SupportRequest>(
      `select ${fields} from public.support_requests where user_id = $1 order by created_at desc, id`, [userId],
    )).rows);
  }

  listForStaff(userId: string): Promise<SupportRequest[]> {
    return this.db.asUser(userId, async (tx) => (await tx.query<SupportRequest>(
      `select ${fields} from public.support_requests order by (status = 'open') desc, created_at, id`,
    )).rows);
  }

  async close(userId: string, id: string, key: string): Promise<SupportCloseResult> {
    try {
      return await this.db.asUser(userId, async (tx) => {
        const { rows: [result] } = await tx.query<SupportRequest & { replayed: boolean }>(
          `select ${fields}, replayed
           from public.close_support_request($1, $2) as result
           cross join lateral (select (result.item).*) as closed`, [id, key],
        );
        if (!result) return 'not_found';
        const { replayed, ...request } = result;
        return { request, replayed };
      });
    } catch (error) {
      if (error instanceof DbError && error.constraint === 'support_requests_close_key_unique') return 'idempotency_conflict';
      if (error instanceof DbError && error.code === '42501') return 'forbidden';
      if (error instanceof DbError && error.code === 'P0002') return 'not_found';
      throw error;
    }
  }
}
