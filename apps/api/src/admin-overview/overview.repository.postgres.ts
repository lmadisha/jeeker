import type { Db } from '../db';
import type { AdminOverviewRepository } from './overview.repository';

export class PostgresAdminOverviewRepository implements AdminOverviewRepository {
  constructor(private readonly db: Db) {}

  countQueues(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ jobsInReview: string; openDisputes: string; pendingVerifications: string; openReports: string }>(`
        select
          (select count(*) from public.jobs where status = 'in_review') as "jobsInReview",
          (select count(*) from public.disputes where status = 'open') as "openDisputes",
          coalesce(public.admin_pending_id_document_count(), 0) + coalesce(public.admin_pending_certificate_count(), 0) as "pendingVerifications",
          (select count(*) from public.reports where status = 'open') as "openReports"
      `);
      const counts = rows[0]!;
      return {
        jobsInReview: Number(counts.jobsInReview),
        openDisputes: Number(counts.openDisputes),
        pendingVerifications: Number(counts.pendingVerifications),
        openReports: Number(counts.openReports),
      };
    });
  }
}
