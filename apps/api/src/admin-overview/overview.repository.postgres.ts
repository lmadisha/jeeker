import type { Db } from '../db';
import type { AdminOverviewRepository } from './overview.repository';

export class PostgresAdminOverviewRepository implements AdminOverviewRepository {
  constructor(private readonly db: Db) {}

  countQueues(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ jobsInReview: string; openDisputes: string }>(`
        select
          (select count(*) from public.jobs where status = 'in_review') as "jobsInReview",
          (select count(*) from public.disputes where status = 'open') as "openDisputes"
      `);
      const counts = rows[0]!;
      return {
        jobsInReview: Number(counts.jobsInReview),
        openDisputes: Number(counts.openDisputes),
      };
    });
  }
}
