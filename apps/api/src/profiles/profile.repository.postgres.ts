import { PROFILE_RECENT_REVIEW_LIMIT } from '@jeeker/shared';

import type { Db } from '../db';
import type { ProfileRepository, WorkerProfileRow } from './profile.repository';

type OfferingRow = Omit<WorkerProfileRow['offerings'][number], 'rate_cents' | 'rating_avg'> & {
  rate_cents: string | null;
  rating_avg: string | null;
};

export class PostgresProfileRepository implements ProfileRepository {
  constructor(private readonly db: Db) {}

  findWorker(viewerId: string, workerId: string) {
    return this.db.asUser(viewerId, async (tx): Promise<WorkerProfileRow | null> => {
      const { rows } = await tx.query<Omit<WorkerProfileRow, 'offerings'>>(
        `select id, first_name, photo_path, id_verified
         from public.users where id = $1 and is_worker and suspended_at is null`,
        [workerId],
      );
      const worker = rows[0];
      if (!worker) return null;
      const offerings = await tx.query<OfferingRow>(
        `select o.category_id, c.name as category_name, o.rate_cents, o.currency, o.jobs_completed, o.rating_avg,
                array(select jsonb_build_object('stars', r.stars, 'comment', r.comment,
                                                'author_first_name', r.author_first_name, 'created_at', r.created_at)
                      from public.published_reviews r
                      where r.subject_id = o.worker_id and r.category_id = o.category_id and r.subject_role = 'worker'
                      order by r.created_at desc, r.id desc limit $2) as recent_reviews
         from public.offerings o join public.categories c on c.id = o.category_id
         where o.worker_id = $1 and o.is_active`,
        [workerId, PROFILE_RECENT_REVIEW_LIMIT],
      );
      return {
        ...worker,
        offerings: offerings.rows.map(({ rate_cents, rating_avg, ...rest }) => ({
          ...rest,
          rate_cents: rate_cents === null ? null : Number(rate_cents),
          rating_avg: rating_avg === null ? null : Number(rating_avg),
        })),
      };
    });
  }
}
