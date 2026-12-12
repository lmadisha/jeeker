import type { Certificate } from '@jeeker/shared';

import type { Db } from '../db';
import type { CertificateRepository, CertificateSubmission } from './certificate.repository';

type StatusRow = { status: Certificate['status']; created_at: Date; rejection_reason: string | null };
type ListRow = { id: string; name: string; category_name: string } & (StatusRow | {
  status: null; created_at: null; rejection_reason: null;
});

function statusOf(row: StatusRow): Certificate {
  return {
    status: row.status,
    submittedAt: row.created_at.toISOString(),
    rejectionReason: row.status === 'rejected' ? row.rejection_reason : null,
  };
}

export class PostgresCertificateRepository implements CertificateRepository {
  constructor(private readonly db: Db) {}

  list(workerId: string) {
    return this.db.asUser(workerId, async (tx) => {
      const { rows } = await tx.query<ListRow>(
        `select r.id, r.name, c.name as category_name, latest.*
         from public.offerings o
         join public.categories c on c.id = o.category_id
         join public.category_requirements r on r.category_id = o.category_id and r.is_active
         left join lateral (
           select status, created_at, rejection_reason
           from public.certificates
           where worker_id = $1 and requirement_id = r.id
           order by created_at desc, id desc limit 1
         ) latest on true
         where o.worker_id = $1
         order by c.name, r.name, r.id`,
        [workerId],
      );
      return rows.map((row) => ({
        id: row.id, name: row.name, categoryName: row.category_name,
        certificate: row.status === null ? null : statusOf(row),
      }));
    });
  }

  submit(workerId: string, requirementId: string, path: string, store: () => Promise<void>) {
    return this.db.asUser(workerId, async (tx): Promise<CertificateSubmission> => {
      const { rows } = await tx.query<StatusRow | { status: null }>(
        `with eligible as (
           select r.id
           from public.category_requirements r
           join public.offerings o on o.category_id = r.category_id
           where o.worker_id = $1 and r.id = $2 and r.is_active
         ), inserted as (
           insert into public.certificates (worker_id, requirement_id, storage_path)
           select $1, id, $3 from eligible
           on conflict (worker_id, requirement_id) where status in ('pending', 'approved') do nothing
           returning status, created_at, rejection_reason
         )
         select inserted.* from eligible left join inserted on true`,
        [workerId, requirementId, path],
      );
      const row = rows[0];
      if (!row) return 'not_found';
      if (row.status === null) {
        const approved = await tx.query(
          `select 1 from public.certificates where worker_id = $1 and requirement_id = $2 and status = 'approved'`,
          [workerId, requirementId],
        );
        return approved.rows.length ? 'certificate_approved' : 'certificate_pending';
      }
      await store();
      return statusOf(row);
    });
  }
}
