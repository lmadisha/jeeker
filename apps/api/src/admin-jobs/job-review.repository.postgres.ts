import type { JobDecisionRequest, JobReviewItem } from '@jeeker/shared';

import type { Db } from '../db';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import { insertNotice } from '../notifications/notification.repository.postgres';
import type { AdminJobRepository, JobDecisionOutcome } from './job-review.repository';

export class PostgresAdminJobRepository implements AdminJobRepository {
  constructor(private readonly db: Db, private readonly sink?: NoticeSink) {}

  listInReview(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<Omit<JobReviewItem, 'startsAt' | 'createdAt'> & { startsAt: Date; createdAt: Date }>(
        `select j.id, j.title, j.description, c.name as "categoryName", j.starts_at as "startsAt",
                j.price_cents as "priceCents", j.currency, j.area, u.first_name as "clientFirstName", j.created_at as "createdAt"
           from public.jobs j
           join public.categories c on c.id = j.category_id
           join public.users u on u.id = j.client_id
          where j.status = 'in_review' and j.client_id <> $1
          order by j.created_at, j.id`,
        [actorId],
      );
      return rows.map((row): JobReviewItem => ({
        ...row, startsAt: row.startsAt.toISOString(), createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  ownerOf(actorId: string, id: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{ client_id: string }>('select client_id from public.jobs where id = $1', [id]);
      return rows[0]?.client_id ?? null;
    });
  }

  async decide(actorId: string, id: string, input: JobDecisionRequest) {
    const notices: Notice[] = [];
    const outcome = await this.db.asUser(actorId, async (tx): Promise<JobDecisionOutcome> => {
      const current = await tx.query<{ client_id: string; status: string; title: string; expired: boolean }>(
        'select client_id, status, title, starts_at <= now() as expired from public.jobs where id = $1 for update', [id],
      );
      const job = current.rows[0];
      if (!job) return 'not_found';
      if (job.client_id === actorId) return 'forbidden';
      const release = input.decision === 'release';
      const status = release ? 'open' : 'cancelled';
      const action = `job.${input.decision}`;
      if (job.status !== 'in_review') {
        if (job.status !== status) return 'already_decided';
        const { rows: [mine] } = await tx.query<{ decided: boolean }>('select public.job_decided_by_actor($1, $2) as decided', [id, action]);
        return mine?.decided ? status : 'already_decided';
      }
      if (release && job.expired) return 'job_expired';
      await tx.query('update public.jobs set status = $2 where id = $1', [id, status]);
      await tx.query(
        `insert into public.audit_log (actor_id, action, target_type, target_id, details)
         values ($1, $2, 'job', $3, $4)`,
        [actorId, action, id, JSON.stringify(release ? {} : { reason: input.reason })],
      );
      const notice: Notice = {
        userId: job.client_id, kind: release ? 'job_released' : 'job_removed', path: `/jobs/${id}`, params: { job_title: job.title },
      };
      if (await insertNotice(tx, notice)) notices.push(notice);
      return status;
    });
    await emitNotices(this.sink, notices);
    return outcome;
  }
}
