import type { Category, Job } from '@jeeker/shared';

import type { Db } from '../db';
import type { JobRepository, NewJob } from './job.repository';

interface JobRow {
  id: string;
  category_id: string;
  title: string;
  description: string;
  starts_at: Date;
  lat: number;
  lng: number;
  address: string;
  price_cents: string;
  currency: 'ZAR';
  workers_needed: number;
  status: Job['status'];
  created_at: Date;
}

const categoryColumns = 'id, name, needs_review';

export class PostgresJobRepository implements JobRepository {
  constructor(private readonly db: Db) {}

  /** categories has no row-level security, only a select grant. asUser keeps one code path. */
  listCategories(userId: string) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<Category>(`select ${categoryColumns} from public.categories where is_active order by name`);
      return rows;
    });
  }

  findCategory(userId: string, id: string) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<Category>(`select ${categoryColumns} from public.categories where is_active and id = $1`, [id]);
      return rows[0] ?? null;
    });
  }

  /** The jobs_api_insert policy checks the client, the category and the status again. */
  create(clientId: string, job: NewJob) {
    return this.db.asUser(clientId, async (tx) => {
      const { rows } = await tx.query<JobRow>(
        `insert into public.jobs (client_id, category_id, title, description, starts_at, location, address,
                                  price_cents, currency, workers_needed, status)
         values ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, $8, $9, $10, $11, $12)
         returning id, category_id, title, description, starts_at, ST_Y(location::geometry) as lat,
                   ST_X(location::geometry) as lng, address, price_cents, currency, workers_needed, status, created_at`,
        [
          clientId, job.category_id, job.title, job.description, job.starts_at, job.location.lng, job.location.lat,
          job.address, job.price_cents, job.currency, job.workers_needed, job.status,
        ],
      );
      const row = rows[0]!;
      return {
        id: row.id,
        category_id: row.category_id,
        title: row.title,
        description: row.description,
        starts_at: row.starts_at.toISOString(),
        location: { lat: row.lat, lng: row.lng },
        address: row.address,
        price_cents: Number(row.price_cents),
        currency: row.currency,
        workers_needed: row.workers_needed,
        status: row.status,
        created_at: row.created_at.toISOString(),
      };
    });
  }
}
