import type { VerificationDecisionRequest, VerificationItem } from '@jeeker/shared';

import type { Db } from '../db';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import { insertNotice } from '../notifications/notification.repository.postgres';
import type { AdminVerificationRepository, VerificationKind, VerificationOutcome } from './verification.repository';

/** Static identifiers only: nothing here comes from a request. */
const sources = {
  id_document: { table: 'id_documents', owner: 'user_id', storagePath: 'id_document_storage_path', path: '/verify-id' },
  certificate: { table: 'certificates', owner: 'worker_id', storagePath: 'certificate_storage_path', path: '/certificates' },
} as const;

type Pending = { id: string; userId: string; firstName: string | null; submittedAt: Date };

export class PostgresAdminVerificationRepository implements AdminVerificationRepository {
  constructor(private readonly db: Db, private readonly sink?: NoticeSink) {}

  listPending(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const documents = await tx.query<Pending>(
        `select d.id, d.user_id as "userId", u.first_name as "firstName", d.created_at as "submittedAt"
           from public.id_documents d join public.users u on u.id = d.user_id
          where d.status = 'pending' and d.user_id <> $1`,
        [actorId],
      );
      const certificates = await tx.query<Pending & { requirementName: string; categoryName: string }>(
        `select c.id, c.worker_id as "userId", u.first_name as "firstName", c.created_at as "submittedAt",
                r.name as "requirementName", k.name as "categoryName"
           from public.certificates c
           join public.users u on u.id = c.worker_id
           join public.category_requirements r on r.id = c.requirement_id
           join public.categories k on k.id = r.category_id
          where c.status = 'pending' and c.worker_id <> $1`,
        [actorId],
      );
      return [
        ...documents.rows.map((row): VerificationItem => ({ ...row, kind: 'id_document', submittedAt: row.submittedAt.toISOString() })),
        ...certificates.rows.map((row): VerificationItem => ({ ...row, kind: 'certificate', submittedAt: row.submittedAt.toISOString() })),
      ].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id));
    });
  }

  ownerOf(actorId: string, id: string, kind: VerificationKind = 'id_document') {
    const { table, owner } = sources[kind];
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ owner: string }>(`select ${owner} as owner from public.${table} where id = $1`, [id]);
      return rows[0]?.owner ?? null;
    });
  }

  storagePath(actorId: string, id: string, kind: VerificationKind = 'id_document') {
    const { storagePath } = sources[kind];
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ path: string | null }>(`select public.${storagePath}($1) as path`, [id]);
      return rows[0]?.path ?? null;
    });
  }

  async decide(actorId: string, id: string, input: VerificationDecisionRequest, kind: VerificationKind = 'id_document') {
    const { table, owner, path } = sources[kind];
    const notices: Notice[] = [];
    const outcome = await this.db.asUser(actorId, async (tx): Promise<VerificationOutcome> => {
      const current = await tx.query<{ owner: string; status: string; decided_by: string | null }>(
        `select ${owner} as owner, status, decided_by from public.${table} where id = $1 for update`, [id],
      );
      const document = current.rows[0];
      if (!document) return 'not_found';
      if (document.owner === actorId) return 'forbidden';
      const approved = input.decision === 'approve';
      if (document.status !== 'pending') {
        return document.decided_by === actorId && document.status === (approved ? 'approved' : 'rejected')
          ? document.status as 'approved' | 'rejected' : 'already_decided';
      }
      await tx.query(
        `update public.${table} set status = $2, rejection_reason = $3, decided_at = statement_timestamp(), decided_by = $4
          where id = $1`,
        [id, approved ? 'approved' : 'rejected', input.decision === 'reject' ? input.reason : null, actorId],
      );
      if (approved && kind === 'id_document') await tx.query('update public.users set id_verified = true where id = $1', [document.owner]);
      await tx.query(
        `insert into public.audit_log (actor_id, action, target_type, target_id, details)
         values ($1, $2, $3, $4, $5)`,
        [actorId, `${kind}.${input.decision}`, kind, id, JSON.stringify(input.decision === 'reject' ? { reason: input.reason } : {})],
      );
      const notice: Notice = {
        userId: document.owner, kind: `${kind}_${approved ? 'approved' : 'rejected'}`, path,
        params: kind === 'certificate' ? { certificateId: id } : {},
      };
      if (await insertNotice(tx, notice)) notices.push(notice);
      return approved ? 'approved' : 'rejected';
    });
    await emitNotices(this.sink, notices);
    return outcome;
  }
}
