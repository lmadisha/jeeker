import type { IdDocument } from '@jeeker/shared';

import type { Db } from '../db';
import type { IdDocumentRepository, IdDocumentSubmission } from './id-document.repository';

type StatusRow = { status: IdDocument['status']; created_at: Date; rejection_reason: string | null };

function statusOf(row: StatusRow): IdDocument {
  return {
    status: row.status,
    submittedAt: row.created_at.toISOString(),
    rejectionReason: row.status === 'rejected' ? row.rejection_reason : null,
  };
}

export class PostgresIdDocumentRepository implements IdDocumentRepository {
  constructor(private readonly db: Db) {}

  latest(userId: string) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<StatusRow>(
        `select status, created_at, rejection_reason from public.id_documents
         where user_id = $1 order by created_at desc, id desc limit 1`,
        [userId],
      );
      return rows[0] ? statusOf(rows[0]) : null;
    });
  }

  submit(userId: string, path: string, store: () => Promise<void>) {
    return this.db.asUser(userId, async (tx): Promise<IdDocumentSubmission> => {
      const account = await tx.query<{ id_verified: boolean }>(
        'select id_verified from public.users where id = $1 for no key update',
        [userId],
      );
      if (account.rows[0]?.id_verified) return 'already_verified';
      const { rows } = await tx.query<StatusRow>(
        `insert into public.id_documents (user_id, storage_path) values ($1, $2)
         on conflict (user_id) where status = 'pending' do nothing
         returning status, created_at, rejection_reason`,
        [userId, path],
      );
      if (!rows[0]) return 'id_document_pending';
      await store();
      return statusOf(rows[0]);
    });
  }
}
