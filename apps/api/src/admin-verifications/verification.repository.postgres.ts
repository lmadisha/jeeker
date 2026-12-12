import type { VerificationDecisionRequest, VerificationItem } from '@jeeker/shared';

import type { Db } from '../db';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import { insertNotice } from '../notifications/notification.repository.postgres';
import type { AdminVerificationRepository, VerificationOutcome } from './verification.repository';

export class PostgresAdminVerificationRepository implements AdminVerificationRepository {
  constructor(private readonly db: Db, private readonly sink?: NoticeSink) {}

  listPending(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ id: string; userId: string; firstName: string | null; submittedAt: Date }>(
        `select d.id, d.user_id as "userId", u.first_name as "firstName", d.created_at as "submittedAt"
           from public.id_documents d join public.users u on u.id = d.user_id
          where d.status = 'pending' and d.user_id <> $1
          order by d.created_at, d.id`,
        [actorId],
      );
      return rows.map((row): VerificationItem => ({ ...row, kind: 'id_document', submittedAt: row.submittedAt.toISOString() }));
    });
  }

  ownerOf(actorId: string, id: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ user_id: string }>('select user_id from public.id_documents where id = $1', [id]);
      return rows[0]?.user_id ?? null;
    });
  }

  storagePath(actorId: string, id: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ path: string | null }>('select public.id_document_storage_path($1) as path', [id]);
      return rows[0]?.path ?? null;
    });
  }

  async decide(actorId: string, id: string, input: VerificationDecisionRequest) {
    const notices: Notice[] = [];
    const outcome = await this.db.asUser(actorId, async (tx): Promise<VerificationOutcome> => {
      const current = await tx.query<{ user_id: string; status: string; decided_by: string | null }>(
        'select user_id, status, decided_by from public.id_documents where id = $1 for update', [id],
      );
      const document = current.rows[0];
      if (!document) return 'not_found';
      if (document.user_id === actorId) return 'forbidden';
      const approved = input.decision === 'approve';
      if (document.status !== 'pending') {
        return document.decided_by === actorId && document.status === (approved ? 'approved' : 'rejected')
          ? document.status as 'approved' | 'rejected' : 'already_decided';
      }
      await tx.query(
        `update public.id_documents set status = $2, rejection_reason = $3, decided_at = statement_timestamp(), decided_by = $4
          where id = $1`,
        [id, approved ? 'approved' : 'rejected', input.decision === 'reject' ? input.reason : null, actorId],
      );
      if (approved) await tx.query('update public.users set id_verified = true where id = $1', [document.user_id]);
      await tx.query(
        `insert into public.audit_log (actor_id, action, target_type, target_id, details)
         values ($1, $2, 'id_document', $3, $4)`,
        [actorId, `id_document.${input.decision}`, id, JSON.stringify(input.decision === 'reject' ? { reason: input.reason } : {})],
      );
      const notice: Notice = {
        userId: document.user_id, kind: approved ? 'id_document_approved' : 'id_document_rejected',
        path: '/verify-id', params: {},
      };
      if (await insertNotice(tx, notice)) notices.push(notice);
      return approved ? 'approved' : 'rejected';
    });
    await emitNotices(this.sink, notices);
    return outcome;
  }
}
