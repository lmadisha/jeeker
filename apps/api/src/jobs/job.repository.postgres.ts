import { URGENT_WINDOW_MS, type Category, type Job, type JobDetail, type OpenJob } from '@jeeker/shared';

import type { Db } from '../db';
import type { JobChanges, JobMutation, JobRepository, NewJob, OpenJobPoint, OpenJobsQuery } from './job.repository';

interface JobRow {
  id: string;
  category_id: string;
  title: string;
  description: string;
  starts_at: Date;
  lat: number;
  lng: number;
  address: string;
  area: string | null;
  price_cents: string;
  currency: 'ZAR';
  workers_needed: number;
  status: Job['status'];
  created_at: Date;
}

const jobColumns = `id, category_id, title, description, starts_at, ST_Y(location::geometry) as lat,
                    ST_X(location::geometry) as lng, address, area, price_cents, currency, workers_needed, status, created_at`;

function toJob({ starts_at, created_at, lat, lng, price_cents, ...rest }: JobRow): Job {
  return { ...rest, starts_at: starts_at.toISOString(), created_at: created_at.toISOString(),
    location: { lat, lng }, price_cents: Number(price_cents) };
}

type OpenJobRow = Omit<OpenJob, 'starts_at' | 'price_cents'> & Pick<JobRow, 'starts_at' | 'price_cents'>;

const callerPoint = 'ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography';
const openJobColumns = `j.id, j.category_id, c.name as category_name, j.title, j.description,
  j.starts_at, j.price_cents, j.currency, j.workers_needed, j.area,
  j.starts_at <= $5::timestamptz as urgent,
  round(ST_Distance(j.location, ${callerPoint}) / 100) * 100 as distance_m`;
const openJobSource = `from public.jobs j
  join public.categories c on c.id = j.category_id
  where j.status = 'open' and j.starts_at > $4::timestamptz and j.client_id <> $1`;

function openJobParameters(userId: string, { lat, lng, now }: OpenJobPoint) {
  return [userId, lng, lat, new Date(now).toISOString(), new Date(now + URGENT_WINDOW_MS).toISOString()];
}

function toOpenJob({ starts_at, price_cents, ...job }: OpenJobRow): OpenJob {
  return { ...job, starts_at: starts_at.toISOString(), price_cents: Number(price_cents) };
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
                                  price_cents, currency, workers_needed, status, area)
         values ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, $8, $9, $10, $11, $12, $13)
         returning ${jobColumns}`,
        [
          clientId, job.category_id, job.title, job.description, job.starts_at, job.location.lng, job.location.lat,
          job.address, job.price_cents, job.currency, job.workers_needed, job.status, job.area ?? null,
        ],
      );
      return toJob(rows[0]!);
    });
  }

  listOpen(userId: string, query: OpenJobsQuery) {
    const { q, cursor, limit, category_id, max_distance_km, starts_after, starts_before, min_price_cents } = query;
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
    return this.db.asUser(userId, async (tx) => {
      // ponytail: sequential scan for search. Add pg_trgm in its own migration when job count makes it slow.
      // Distance is rounded to 100 m before sorting, so neither the response nor the cursor gives the exact place.
      // A job crossing the 24 h line between pages may repeat or be skipped once.
      const { rows } = await tx.query<OpenJobRow>(
        `with ranked as (
           select ${openJobColumns}
           ${openJobSource}
             and ($6::text is null or j.title ilike $6 escape chr(92) or j.description ilike $6 escape chr(92))
             and ($11::uuid is null or j.category_id = $11)
             and ($13::timestamptz is null or j.starts_at >= $13)
             and ($14::timestamptz is null or j.starts_at < $14)
             and ($15::integer is null or j.price_cents >= $15)
         )
         select * from ranked
         where ($7::uuid is null or (not urgent, distance_m, id) > (not $8::boolean, $9::double precision, $7::uuid))
           -- Filter on the rounded distance: an exact radius test would let a caller narrow a job's place below 100 m.
           and ($12::integer is null or distance_m <= $12 * 1000)
         order by (not urgent), distance_m, id
         limit $10`,
        [...openJobParameters(userId, query), pattern, cursor?.id, cursor?.urgent, cursor?.distance_m, limit,
          category_id, max_distance_km, starts_after, starts_before, min_price_cents],
      );
      return rows.map(toOpenJob);
    });
  }

  findOpen(userId: string, id: string, point: OpenJobPoint) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<OpenJobRow>(
        `select ${openJobColumns} ${openJobSource} and j.id = $6`,
        [...openJobParameters(userId, point), id],
      );
      return rows[0] ? toOpenJob(rows[0]) : null;
    });
  }

  listOwn(clientId: string) {
    return this.db.asUser(clientId, async (tx) => {
      const { rows } = await tx.query<Pick<JobRow, 'id' | 'title' | 'starts_at' | 'price_cents' | 'currency' | 'status' | 'area'>>(
        `select id, title, starts_at, price_cents, currency, status, area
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

  updateOwn(clientId: string, id: string, input: JobChanges) {
    return this.change(clientId, id, input);
  }

  cancelOwn(clientId: string, id: string) {
    return this.change(clientId, id);
  }

  private change(clientId: string, id: string, input?: JobChanges): Promise<JobMutation> {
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
            price_cents = coalesce($9, price_cents), workers_needed = coalesce($10, workers_needed),
            area = case when $11::boolean then $12::text else area end
           where ${unbooked} and j.status in ('open', 'in_review') returning ${jobColumns}`,
          [clientId, id, input.title, input.description, input.starts_at, input.address,
            input.location?.lng, input.location?.lat, input.price_cents, input.workers_needed,
            input.area !== undefined, input.area],
        )
        : await tx.query<JobRow>(
          `update public.jobs j set status = 'cancelled'
           where ${unbooked} and j.status = 'open' returning ${jobColumns}`, [clientId, id],
        );
      return rows[0] ? toJob(rows[0]) : 'job_not_open';
    });
  }
}
