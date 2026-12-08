import { URGENT_WINDOW_MS, type Category, type Job, type JobDetail, type JobUpdate, type OpenJob } from '@jeeker/shared';

import type { Db } from '../db';
import type { JobMutation, JobRepository, NewJob, OpenJobsQuery } from './job.repository';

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

const jobColumns = `id, category_id, title, description, starts_at, ST_Y(location::geometry) as lat,
                    ST_X(location::geometry) as lng, address, price_cents, currency, workers_needed, status, created_at`;

function toJob({ starts_at, created_at, lat, lng, price_cents, ...rest }: JobRow): Job {
  return { ...rest, starts_at: starts_at.toISOString(), created_at: created_at.toISOString(),
    location: { lat, lng }, price_cents: Number(price_cents) };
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
         returning ${jobColumns}`,
        [
          clientId, job.category_id, job.title, job.description, job.starts_at, job.location.lng, job.location.lat,
          job.address, job.price_cents, job.currency, job.workers_needed, job.status,
        ],
      );
      return toJob(rows[0]!);
    });
  }

  listOpen(userId: string, { lat, lng, q, cursor, limit, now }: OpenJobsQuery) {
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
    return this.db.asUser(userId, async (tx) => {
      // ponytail: sequential scan for search. Add pg_trgm in its own migration when job count makes it slow.
      // Distance is rounded to 100 m before sorting, so neither the response nor the cursor gives the exact place.
      // A job crossing the 24 h line between pages may repeat or be skipped once.
      const { rows } = await tx.query<Omit<OpenJob, 'starts_at' | 'price_cents'> & Pick<JobRow, 'starts_at' | 'price_cents'>>(
        `with ranked as (
           select j.id, j.category_id, c.name as category_name, j.title, j.description,
                  j.starts_at, j.price_cents, j.currency, j.workers_needed,
                  j.starts_at <= $5::timestamptz as urgent,
                  round(ST_Distance(j.location, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) / 100) * 100 as distance_m
           from public.jobs j
           join public.categories c on c.id = j.category_id
           where j.status = 'open' and j.starts_at > $4::timestamptz and j.client_id <> $1
             and ($6::text is null or j.title ilike $6 escape chr(92) or j.description ilike $6 escape chr(92))
         )
         select id, category_id, category_name, title, description, starts_at, price_cents, currency,
                workers_needed, urgent, distance_m
         from ranked
         where $7::uuid is null or (not urgent, distance_m, id) > (not $8::boolean, $9::double precision, $7::uuid)
         order by (not urgent), distance_m, id
         limit $10`,
        [userId, lng, lat, new Date(now).toISOString(), new Date(now + URGENT_WINDOW_MS).toISOString(),
          pattern, cursor?.id, cursor?.urgent, cursor?.distance_m, limit],
      );
      return rows.map((row) => ({ ...row, starts_at: row.starts_at.toISOString(), price_cents: Number(row.price_cents) }));
    });
  }

  listOwn(clientId: string) {
    return this.db.asUser(clientId, async (tx) => {
      const { rows } = await tx.query<Pick<JobRow, 'id' | 'title' | 'starts_at' | 'price_cents' | 'currency' | 'status'>>(
        `select id, title, starts_at, price_cents, currency, status
         from public.jobs where client_id = $1 order by created_at desc, id desc`, [clientId],
      );
      return rows.map((row) => ({ ...row, starts_at: row.starts_at.toISOString(), price_cents: Number(row.price_cents) }));
    });
  }

  findOwn(clientId: string, id: string) {
    return this.db.asUser(clientId, async (tx) => {
      const { rows } = await tx.query<{ client_id: string }>(
        'select client_id from public.jobs where client_id = $1 and id = $2', [clientId, id],
      );
      return rows[0] ?? null;
    });
  }

  detail(clientId: string, id: string) {
    return this.db.asUser(clientId, async (tx): Promise<JobDetail | null> => {
      const { rows } = await tx.query<JobRow & Pick<JobDetail, 'applicant_count' | 'has_booking' | 'category_name'>>(
        `select ${jobColumns},
          (select name from public.categories c where c.id = j.category_id) as category_name,
          (select count(*)::integer from public.applications a where a.job_id = j.id and a.status <> 'withdrawn') as applicant_count,
          exists (select 1 from public.bookings b where b.job_id = j.id) as has_booking
         from public.jobs j where j.client_id = $1 and j.id = $2`, [clientId, id],
      );
      const row = rows[0];
      if (!row) return null;
      const { applicant_count, has_booking, category_name, ...job } = row;
      return { ...toJob(job), applicant_count, has_booking, category_name };
    });
  }

  updateOwn(clientId: string, id: string, input: JobUpdate) {
    return this.change(clientId, id, input);
  }

  cancelOwn(clientId: string, id: string) {
    return this.change(clientId, id);
  }

  private change(clientId: string, id: string, input?: JobUpdate): Promise<JobMutation> {
    return this.db.asUser(clientId, async (tx) => {
      // Booking inserts lock the same job in guard_booking_insert. Take the lock first so
      // the next statement sees any booking committed while this transaction was waiting.
      const { rowCount } = await tx.query(
        'select id from public.jobs where client_id = $1 and id = $2 for no key update', [clientId, id],
      );
      if (!rowCount) return 'not_found';

      const unbooked = `j.client_id = $1 and j.id = $2 and not exists (
        select 1 from public.bookings b where b.job_id = j.id
      )`;
      const { rows } = input
        ? await tx.query<JobRow>(
          `update public.jobs j set
            title = coalesce($3, title), description = coalesce($4, description),
            starts_at = coalesce($5, starts_at), address = coalesce($6, address),
            location = coalesce(ST_SetSRID(ST_MakePoint($7, $8), 4326)::geography, location),
            price_cents = coalesce($9, price_cents), workers_needed = coalesce($10, workers_needed)
           where ${unbooked} and j.status in ('open', 'in_review') returning ${jobColumns}`,
          [clientId, id, input.title, input.description, input.starts_at, input.address,
            input.location?.lng, input.location?.lat, input.price_cents, input.workers_needed],
        )
        : await tx.query<JobRow>(
          `update public.jobs j set status = 'cancelled'
           where ${unbooked} and j.status = 'open' returning ${jobColumns}`, [clientId, id],
        );
      return rows[0] ? toJob(rows[0]) : 'job_not_open';
    });
  }
}
