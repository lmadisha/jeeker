import { hasPhoneIn, requirePhone } from '../accounts/phone-gate';
import { requireVerifiedEmail, verifyEmailIn } from '../accounts/email-gate';
import { addressInText, MY_APPLICATIONS_LIMIT, URGENT_WINDOW_MS, type Category, type Job, type JobApplication, type JobDetail, type JobRequirement, type MyApplication, type MyOffering, type OpenJob, type PublicJobField } from '@jeeker/shared';

import { blockedPeers, isBlockedBetween } from '../blocks/block.repository.postgres';
import { DbError, type Db, type Tx } from '../db';
import { insertNotice } from '../notifications/notification.repository.postgres';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import type { ApplicationReviewError, ApplyResult, DraftFactsResult, JobApplicantRow, JobChanges, JobMutation, JobRecommendationCandidate, JobRepository, NewJob, OpenJobPoint, OpenJobsQuery, RejectResult, ShortlistResult, WithdrawResult } from './job.repository';

/** Thrown inside the edit's transaction to undo it. The message holds no text of the job. */
class AddressRefused extends Error {
  constructor(readonly field: PublicJobField) {
    super('The job would repeat its private address');
  }
}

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
  applicant_cap: number | null;
  status: Job['status'];
  created_at: Date;
}

/** The exact place comes from job_private_location(): the API role cannot select it from the table. */
const jobColumns = `j.id, j.category_id, j.title, j.description, j.starts_at, ST_Y(p.location::geometry) as lat,
  ST_X(p.location::geometry) as lng, p.address, j.area, j.price_cents, j.currency, j.workers_needed, j.applicant_cap, j.status, j.created_at`;
const ownJobTables = `from public.jobs j cross join public.job_private_location(j.id) p`;
/** The job is aliased as `j`. */
export const hasLiveBooking = `exists (
  select 1 from public.bookings b where b.job_id = j.id and b.status not in ('cancelled', 'refunded')
)`;

function toJob({ starts_at, created_at, lat, lng, price_cents, ...rest }: JobRow): Job {
  return { ...rest, starts_at: starts_at.toISOString(), created_at: created_at.toISOString(),
    location: { lat, lng }, price_cents: Number(price_cents) };
}

async function readOwnJob(tx: Tx, id: string): Promise<Job> {
  const { rows } = await tx.query<JobRow>(`select ${jobColumns} ${ownJobTables} where j.id = $1`, [id]);
  return toJob(rows[0]!);
}

type OpenJobRow = Omit<OpenJob, 'starts_at' | 'price_cents'> & Pick<JobRow, 'starts_at' | 'price_cents'>;

const callerPoint = 'ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography';
const openJobFields = `j.id, j.category_id, c.name as category_name, j.title, j.description,
  j.starts_at, j.price_cents, j.currency, j.workers_needed, j.area`;
const openJobColumns = `${openJobFields}, j.starts_at <= $5::timestamptz as urgent,
  round(ST_Distance(j.public_location, ${callerPoint}) / 1000) * 1000 as distance_m`;
const openJobTables = `from public.jobs j join public.categories c on c.id = j.category_id`;
const openJobVisibility = (timeParameter: '$2' | '$4') =>
  `j.status = 'open' and j.starts_at > ${timeParameter}::timestamptz and j.client_id <> $1`;
const openJobSource = `${openJobTables} where ${openJobVisibility('$4')}`;
const categoryAverageRating = `(select avg(r.rating_avg) from public.offerings r
  where r.category_id = j.category_id and r.is_active and r.rating_avg is not null)`;

function openJobParameters(userId: string, { lat, lng, now }: OpenJobPoint) {
  return [userId, lng, lat, new Date(now).toISOString(), new Date(now + URGENT_WINDOW_MS).toISOString()];
}

function toOpenJob({ starts_at, price_cents, ...job }: OpenJobRow): OpenJob {
  return { ...job, starts_at: starts_at.toISOString(), price_cents: Number(price_cents) };
}

const ALL_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** availability is `{ "days": ["mon", ...] }`. Nothing set (the default `{}`) means every day. */
export function availableDays(availability: { days?: string[] } | null): string[] {
  return Array.isArray(availability?.days) ? availability.days : ALL_DAYS;
}

type OfferingRow = Omit<MyOffering, 'rate_cents' | 'rating_avg'> & {
  rate_cents: string | null;
  rating_avg: string | null;
};

function toOffering({ rate_cents, currency, jobs_completed, rating_avg }: OfferingRow): MyOffering {
  return {
    rate_cents: rate_cents === null ? null : Number(rate_cents),
    currency,
    jobs_completed,
    rating_avg: rating_avg === null ? null : Number(rating_avg),
  };
}

const activeOffering = `from public.offerings where worker_id = $1 and category_id = $2 and is_active`;

const categoryColumns = `id, name, needs_review,
  array(select r.name from public.category_requirements r
        where r.category_id = categories.id and r.is_active
        order by r.name, r.id) as requirements`;

async function requirementsByCategory(tx: Tx, workerId: string, categoryIds: string[]) {
  const requirements = new Map<string, JobRequirement[]>();
  if (!categoryIds.length) return requirements;
  const { rows } = await tx.query<JobRequirement & { category_id: string }>(
    `select r.category_id, r.id, r.name, case
              when exists (select 1 from public.certificates c where c.worker_id = $1 and c.requirement_id = r.id and c.status = 'approved') then 'approved'
              when exists (select 1 from public.certificates c where c.worker_id = $1 and c.requirement_id = r.id and c.status = 'pending') then 'pending'
              else 'needed' end as status
       from public.category_requirements r
      where r.category_id = any($2::uuid[]) and r.is_active
      order by r.name, r.id`, [workerId, categoryIds],
  );
  for (const { category_id, ...requirement } of rows) {
    const category = requirements.get(category_id);
    if (category) category.push(requirement);
    else requirements.set(category_id, [requirement]);
  }
  return requirements;
}

/** Names of the category's active requirements without an approved certificate for the worker. */
async function missingRequirements(tx: Tx, workerId: string, categoryId: string) {
  const { rows } = await tx.query<{ name: string }>(
    `select r.name from public.category_requirements r
      where r.category_id = $1 and r.is_active
        and not exists (select 1 from public.certificates c
                         where c.worker_id = $2 and c.requirement_id = r.id and c.status = 'approved')
      order by r.name, r.id`, [categoryId, workerId],
  );
  return rows.map(({ name }) => name);
}

export class PostgresJobRepository implements JobRepository {
  constructor(private readonly db: Db, private readonly onNotice?: NoticeSink) {}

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
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.jobs (client_id, category_id, title, description, starts_at, location, address,
                                  price_cents, currency, workers_needed, status, area, applicant_cap)
         values ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, $8, $9, $10, $11, $12, $13, $14)
         returning id`,
        [
          clientId, job.category_id, job.title, job.description, job.starts_at, job.location.lng, job.location.lat,
          job.address, job.price_cents, job.currency, job.workers_needed, job.status, job.area ?? null, job.applicant_cap ?? null,
        ],
      );
      return readOwnJob(tx, rows[0]!.id);
    });
  }

  listOpen(userId: string, query: OpenJobsQuery) {
    const { q, cursor, limit, category_id, max_distance_km, starts_after, starts_before, min_price_cents } = query;
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
    return this.db.asUser(userId, async (tx) => {
      // ponytail: sequential scan for search. Add pg_trgm in its own migration when job count makes it slow.
      // Distance is whole km from the public point, for the sort and the cursor too: nothing gives the exact place.
      // A job crossing the 24 h line between pages may repeat or be skipped once.
      const { rows } = await tx.query<OpenJobRow>(
        `with ranked as (
           select ${openJobColumns}
           ${openJobSource}
             and (j.applicant_cap is null or not public.job_is_full(j.id))
             and ($6::text is null or j.title ilike $6 escape chr(92) or j.description ilike $6 escape chr(92))
             and ($11::uuid is null or j.category_id = $11)
             and ($13::timestamptz is null or j.starts_at >= $13)
             and ($14::timestamptz is null or j.starts_at < $14)
             and ($15::integer is null or j.price_cents >= $15)
         )
         select * from ranked
         where ($7::uuid is null or (not urgent, distance_m, id) > (not $8::boolean, $9::double precision, $7::uuid))
           -- Filter on the rounded distance, so that the filter says no more than the response.
           and ($12::integer is null or distance_m <= $12 * 1000)
         order by (not urgent), distance_m, id
         limit $10`,
        [...openJobParameters(userId, query), pattern, cursor?.id, cursor?.urgent, cursor?.distance_m, limit,
          category_id, max_distance_km, starts_after, starts_before, min_price_cents],
      );
      return rows.map(toOpenJob);
    });
  }

  listRecommendationCandidates(userId: string, now: number): Promise<JobRecommendationCandidate[]> {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<OpenJobRow & {
        client_id: string;
        distance_km: number;
        max_distance_km: number;
        availability: { days?: string[] };
        rating_avg: string | null;
        category_average_rating: string | null;
        jobs_completed: number;
        cancellations: number;
      }>(
        `select ${openJobFields}, j.client_id, j.starts_at <= $3::timestamptz as urgent,
                round(d.metres / 1000) * 1000 as distance_m, d.metres / 1000 as distance_km,
                o.max_distance_km, o.availability, o.rating_avg, o.jobs_completed, o.cancellations,
                case when o.rating_avg is null then ${categoryAverageRating} end as category_average_rating
         ${openJobTables}
         join public.offerings o on o.category_id = j.category_id and o.worker_id = $1 and o.is_active
         join public.own_offering_bases() b on b.offering_id = o.id
         cross join lateral (select ST_Distance(b.base_location, j.public_location) as metres) d
         where ${openJobVisibility('$2')} and j.accepting_applications
           and (j.applicant_cap is null or not public.job_is_full(j.id))
           and not exists (select 1 from public.applications a where a.job_id = j.id and a.worker_id = $1)`,
        [userId, new Date(now).toISOString(), new Date(now + URGENT_WINDOW_MS).toISOString()],
      );
      const blocked = await blockedPeers(tx, [...new Set(rows.map(({ client_id }) => client_id))]);
      const requirements = await requirementsByCategory(tx, userId, [...new Set(rows.map(({ category_id }) => category_id))]);
      return rows.flatMap(({ client_id, distance_km, max_distance_km, availability, rating_avg, category_average_rating,
        jobs_completed, cancellations, ...job }) => blocked.has(client_id) ? [] : [{
        job: toOpenJob(job),
        requirements: requirements.get(job.category_id) ?? [],
        match: {
          sameCategory: true,
          distanceKm: distance_km,
          maxDistanceKm: max_distance_km,
          availableDays: availableDays(availability),
          jobStartsAt: job.starts_at,
          ratingAvg: rating_avg === null ? null : Number(rating_avg),
          categoryAverageRating: category_average_rating === null ? null : Number(category_average_rating),
          jobsCompleted: jobs_completed,
          cancellations,
        },
      }]);
    });
  }

  findOpen(userId: string, id: string, point: OpenJobPoint) {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [job] } = await tx.query<OpenJobRow & { application_id: string | null; client_rating: number | null; applications_closed: boolean }>(
        `select ${openJobColumns}, (
           select a.id from public.applications a where a.job_id = j.id and a.worker_id = $1
         ) as application_id, (
           select avg(r.stars)::float8 from public.published_reviews r
           where r.subject_id = j.client_id and r.subject_role = 'client'
         ) as client_rating, not j.accepting_applications or public.job_is_full(j.id) as applications_closed
         ${openJobSource} and j.id = $6`,
        [...openJobParameters(userId, point), id],
      );
      if (!job) return null;
      const { rows: [offering] } = await tx.query<OfferingRow>(
        `select rate_cents, currency, jobs_completed, rating_avg ${activeOffering}`, [userId, job.category_id],
      );
      const requirements = (await requirementsByCategory(tx, userId, [job.category_id])).get(job.category_id) ?? [];
      const { client_rating, application_id, applications_closed, ...fields } = job;
      return {
        ...toOpenJob(fields), requirements, client_rating, applied: application_id !== null, applications_closed,
        ...(application_id && { application_id }),
        my_offering: offering ? toOffering(offering) : null,
      };
    });
  }

  async apply(userId: string, jobId: string, note: string | null): Promise<ApplyResult> {
    const notices: Notice[] = [];
    let categoryId = '';
    try {
      const result = await this.db.asUser(userId, async (tx): Promise<ApplyResult> => {
        const { rows: [job] } = await tx.query<{
          client_id: string; category_id: string; title: string; status: Job['status']; started: boolean; accepting_applications: boolean;
        }>(
          `select client_id, category_id, title, status, starts_at <= now() as started,
              accepting_applications and not public.job_is_full(id) as accepting_applications
           from public.jobs where id = $1`, [jobId],
        );
        if (!job || job.client_id === userId) return 'not_found';
        if (await isBlockedBetween(tx, userId, job.client_id)) return 'blocked';
        if (job.status !== 'open' || job.started) return 'job_not_open';
        const existing = await tx.query(
          'select 1 from public.applications where job_id = $1 and worker_id = $2', [jobId, userId],
        );
        if (existing.rowCount) return 'already_applied';
        if (!job.accepting_applications) return 'applications_closed';
        const { rows: [offering] } = await tx.query<{ id: string }>(
          `select id ${activeOffering}`, [userId, job.category_id],
        );
        if (!offering) return 'offering_missing';
        categoryId = job.category_id;
        // In the transaction that inserts the application. A pending or rejected certificate does not count.
        const names = await missingRequirements(tx, userId, job.category_id);
        if (names.length) return { kind: 'requirement_missing', names };
        if (await requireVerifiedEmail(verifyEmailIn(tx), userId)) return 'email_unverified';
        if (await requirePhone(hasPhoneIn(tx), userId)) return 'phone_required';
        const { rows: [application] } = await tx.query<Omit<JobApplication, 'created_at'> & { created_at: Date }>(
          `insert into public.applications (job_id, worker_id, offering_id, note)
           values ($1, $2, $3, $4)
           returning id, job_id, status, note, created_at`, [jobId, userId, offering.id, note],
        );
        // Same transaction as the application: the client is told only about an application that was saved.
        const notice: Notice = {
          userId: job.client_id, kind: 'application', path: `/jobs/${jobId.toLowerCase()}/applicants`, params: { job_title: job.title },
        };
        if (await insertNotice(tx, notice)) notices.push(notice);
        return { ...application!, created_at: application!.created_at.toISOString() };
      });
      await emitNotices(this.onNotice, notices);
      return result;
    } catch (error) {
      // asUser rolls back the failed insert before mapping the concurrent duplicate.
      if (error instanceof DbError && error.code === '23505') return 'already_applied';
      // The insert trigger refused: a requirement arrived after the check above.
      if (error instanceof DbError && error.code === 'JK006') {
        const names = await this.db.asUser(userId, (tx) => missingRequirements(tx, userId, categoryId));
        return { kind: 'requirement_missing', names };
      }
      if (error instanceof DbError && error.code === 'JK008') return 'applications_closed';
      // The insert policy refuses when the job closed or paused between the checks above and the insert.
      if (error instanceof DbError && error.code === '42501') return 'job_not_open';
      throw error;
    }
  }

  draftFacts(userId: string, jobId: string): Promise<DraftFactsResult> {
    return this.db.asUser(userId, async (tx): Promise<DraftFactsResult> => {
      const { rows: [job] } = await tx.query<{
        client_id: string; category_id: string; title: string; status: Job['status']; started: boolean; accepting_applications: boolean;
      }>(
        `select client_id, category_id, title, status, starts_at <= now() as started,
            accepting_applications and not public.job_is_full(id) as accepting_applications
         from public.jobs where id = $1`, [jobId],
      );
      if (!job || job.client_id === userId) return 'not_found';
      if (await isBlockedBetween(tx, userId, job.client_id)) return 'blocked';
      if (job.status !== 'open' || job.started) return 'job_not_open';
      const existing = await tx.query(
        'select 1 from public.applications where job_id = $1 and worker_id = $2', [jobId, userId],
      );
      if (existing.rowCount) return 'already_applied';
      if (!job.accepting_applications) return 'applications_closed';
      const { rows: [offering] } = await tx.query<{ jobs_completed: number; rating_avg: number | null; category_name: string }>(
        `select o.jobs_completed, o.rating_avg::float8 as rating_avg, c.name as category_name
           from public.offerings o join public.categories c on c.id = o.category_id
          where o.worker_id = $1 and o.category_id = $2 and o.is_active`, [userId, job.category_id],
      );
      if (!offering) return 'offering_missing';
      const names = await missingRequirements(tx, userId, job.category_id);
      if (names.length) return { kind: 'requirement_missing', names };
      return { title: job.title, ...offering };
    });
  }

  async listApplications(workerId: string): Promise<MyApplication[]> {
    // Job policies hide filled and cancelled jobs, so the job's summary comes from this function.
    const { rows } = await this.db.asUser(workerId, (tx) =>
      tx.query<Omit<JobApplication, 'created_at'> & { created_at: Date; booking_id: string | null;
        title: string; starts_at: Date; area: MyApplication['job']['area'] }>(
        `select a.id, a.job_id, a.status, a.note, a.created_at,
                case when a.status = 'hired' then (
                  select b.id from public.bookings b
                  where b.application_id = a.id and b.worker_id = a.worker_id and b.funded_at is not null
                  order by b.funded_at desc, b.id desc limit 1
                ) end as booking_id,
                j.title, j.starts_at, j.area
           from public.applications a
           join public.my_application_jobs() j on j.id = a.job_id
          where a.worker_id = $1
          order by a.created_at desc, a.id desc limit $2`, [workerId, MY_APPLICATIONS_LIMIT],
      ),
    );
    return rows.map(({ job_id, created_at, booking_id, title, starts_at, area, ...application }) => ({
      ...application,
      job: { id: job_id, title, starts_at: starts_at.toISOString(), area },
      created_at: created_at.toISOString(),
      ...(booking_id && { booking_id }),
    }));
  }

  findWorkerApplicationOwner(workerId: string, id: string) {
    return this.db.asUser(workerId, async (tx) => {
      const { rows: [application] } = await tx.query<{ worker_id: string }>(
        'select worker_id from public.applications where id = $1 and worker_id = $2', [id, workerId],
      );
      return application ?? null;
    });
  }

  withdrawApplication(workerId: string, id: string): Promise<WithdrawResult> {
    return this.db.asUser(workerId, async (tx) => {
      // Share the application row lock with funding and review so only one transition wins.
      const { rows: [application] } = await tx.query<Omit<JobApplication, 'created_at'> & { created_at: Date }>(
        `select id, job_id, status, note, created_at from public.applications
          where id = $1 and worker_id = $2 for no key update`, [id, workerId],
      );
      if (!application) return 'not_found';
      if (application.status === 'hired') return 'already_hired';
      if (application.status !== 'pending') return 'not_pending';
      // A hire awaiting payment keeps the application pending. Withdrawing then would strand a late payment.
      const { rows: [unpaid] } = await tx.query(
        "select 1 from public.bookings where application_id = $1 and status = 'awaiting_payment'", [id],
      );
      if (unpaid) return 'booking_pending';

      // The worker's update guard requires the shortlist flag to stay as it was.
      await tx.query("update public.applications set status = 'withdrawn' where id = $1", [id]);
      return { ...application, status: 'withdrawn', created_at: application.created_at.toISOString() };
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
          ${hasLiveBooking} as has_booking
         ${ownJobTables} where j.client_id = $1 and j.id = $2`, [clientId, id],
      );
      const row = rows[0];
      if (!row) return null;
      const { applicant_count, has_booking, category_name, ...job } = row;
      return { ...toJob(job), applicant_count, has_booking, category_name };
    });
  }

  applicants(clientId: string, jobId: string) {
    return this.db.asUser(clientId, async (tx): Promise<JobApplicantRow[]> => {
      const { rows } = await tx.query<OfferingRow & Pick<JobApplicantRow, 'application_id' | 'status' | 'note' | 'shortlisted'> & {
        applied_at: Date;
        worker_id: string;
        first_name: string | null;
        id_verified: boolean;
        photo_path: string | null;
        same_category: boolean;
        distance_km: number | null;
        max_distance_km: number;
        availability: { days?: string[] };
        cancellations: number;
        job_starts_at: Date;
        category_average_rating: string | null;
        category_name: string;
      }>(
        // Inner joins: applications.worker_id and offering_id are not-null foreign keys, so the
        // list matches applicant_count in detail().
        `select a.id as application_id, a.status, a.shortlisted, a.note, a.created_at as applied_at,
                a.worker_id, u.first_name, u.id_verified, u.photo_path,
                o.rate_cents, o.currency, o.jobs_completed, o.rating_avg,
                o.category_id = j.category_id as same_category,
                ST_Distance(o.public_base_location, p.location) / 1000 as distance_km,
                o.max_distance_km, o.availability, o.cancellations, j.starts_at as job_starts_at,
                ${categoryAverageRating} as category_average_rating,
                (select name from public.categories c where c.id = j.category_id) as category_name
         from public.applications a
         join public.jobs j on j.id = a.job_id and j.client_id = $1
         join public.users u on u.id = a.worker_id
         join public.offerings o on o.id = a.offering_id
         cross join public.job_private_location($2) p
         where a.job_id = $2 and a.status <> 'withdrawn'
         order by a.created_at, a.id`, [clientId, jobId],
      );
      return rows.map((row) => ({
        application_id: row.application_id,
        status: row.status,
        shortlisted: row.shortlisted,
        note: row.note,
        applied_at: row.applied_at.toISOString(),
        worker: { id: row.worker_id, first_name: row.first_name, id_verified: row.id_verified, photo_path: row.photo_path },
        offering: toOffering(row),
        category_name: row.category_name,
        match: {
          sameCategory: row.same_category,
          distanceKm: row.distance_km,
          maxDistanceKm: row.max_distance_km,
          availableDays: availableDays(row.availability),
          jobStartsAt: row.job_starts_at,
          ratingAvg: row.rating_avg === null ? null : Number(row.rating_avg),
          categoryAverageRating: row.category_average_rating === null ? null : Number(row.category_average_rating),
          jobsCompleted: row.jobs_completed,
          cancellations: row.cancellations,
        },
      }));
    });
  }

  findApplicationOwner(clientId: string, id: string) {
    return this.db.asUser(clientId, async (tx) => {
      const { rows } = await tx.query<{ client_id: string }>(
        `select j.client_id from public.applications a
         join public.jobs j on j.id = a.job_id and j.client_id = $1
         where a.id = $2`, [clientId, id],
      );
      return rows[0] ?? null;
    });
  }

  setShortlisted(clientId: string, id: string, shortlisted: boolean): Promise<ShortlistResult> {
    return this.reviewApplication(clientId, id, false, async (tx, application) => {
      if (application.shortlisted !== shortlisted) {
        await tx.query('update public.applications set shortlisted = $2 where id = $1', [id, shortlisted]);
      }
      return { id, shortlisted };
    }, async (tx, workerId) => shortlisted && await isBlockedBetween(tx, clientId, workerId) ? 'blocked' : null);
  }

  rejectApplication(clientId: string, id: string): Promise<RejectResult> {
    return this.reviewApplication<Exclude<RejectResult, ApplicationReviewError>>(clientId, id, true, async (tx, application) => {
      if (application.status !== 'rejected' || application.shortlisted) {
        await tx.query("update public.applications set status = 'rejected', shortlisted = false where id = $1", [id]);
      }
      return { id, status: 'rejected' as const };
    });
  }

  private reviewApplication<T, Conflict extends string = never>(
    clientId: string,
    id: string,
    allowRejected: boolean,
    update: (tx: Tx, application: Pick<JobApplication, 'status'> & { shortlisted: boolean }) => Promise<T>,
    beforeLock?: (tx: Tx, workerId: string) => Promise<Conflict | null>,
  ): Promise<T | ApplicationReviewError | Conflict> {
    return this.db.asUser(clientId, async (tx) => {
      if (beforeLock) {
        const { rows: [party] } = await tx.query<{ worker_id: string }>(
          `select a.worker_id from public.applications a
           join public.jobs j on j.id = a.job_id and j.client_id = $1 where a.id = $2`, [clientId, id],
        );
        if (!party) return 'not_found';
        const conflict = await beforeLock(tx, party.worker_id);
        if (conflict) return conflict;
      }
      const { rows: [application] } = await tx.query<Pick<JobApplication, 'status'> & { shortlisted: boolean }>(
        `select a.status, a.shortlisted from public.applications a
         join public.jobs j on j.id = a.job_id and j.client_id = $1
         where a.id = $2 for no key update of a`, [clientId, id],
      );
      if (!application) return 'not_found';
      if (application.status !== 'pending' && !(allowRejected && application.status === 'rejected')) {
        return 'application_not_pending';
      }
      return update(tx, application);
    });
  }

  updateOwn(clientId: string, id: string, input: JobChanges) {
    return this.change(clientId, id, input);
  }

  cancelOwn(clientId: string, id: string) {
    return this.change(clientId, id);
  }

  private change(clientId: string, id: string, input?: JobChanges): Promise<JobMutation> {
    return this.db.asUser<JobMutation>(clientId, async (tx) => {
      // Booking inserts lock the same job in guard_booking_insert. Take the lock first so
      // the next statement sees any booking committed while this transaction was waiting.
      const { rowCount } = await tx.query(
        'select id from public.jobs where client_id = $1 and id = $2 for no key update', [clientId, id],
      );
      if (!rowCount) return 'not_found';

      const unbooked = `j.client_id = $1 and j.id = $2 and not ${hasLiveBooking}`;
      let sql = `update public.jobs j set status = 'cancelled' where ${unbooked} and j.status = 'open' returning id`;
      const values: unknown[] = [clientId, id];
      if (input) {
        values.push(input.title, input.description, input.starts_at, input.price_cents, input.workers_needed,
          input.area !== undefined, input.area);
        // The API role cannot read the exact columns, so an unchanged one is left out instead of coalesced.
        let place = '';
        if (input.applicant_cap !== undefined) place += `, applicant_cap = $${values.push(input.applicant_cap)}`;
        if (input.address !== undefined) place += `, address = $${values.push(input.address)}`;
        if (input.location) {
          place += `, location = ST_SetSRID(ST_MakePoint($${values.push(input.location.lng)}, $${values.push(input.location.lat)}), 4326)::geography`;
        }
        sql = `update public.jobs j set
            title = coalesce($3, title), description = coalesce($4, description),
            starts_at = coalesce($5, starts_at), price_cents = coalesce($6, price_cents),
            workers_needed = coalesce($7, workers_needed), area = case when $8::boolean then $9::text else area end${place}
          where ${unbooked} and j.status in ('open', 'in_review') returning id`;
      }
      const { rows } = await tx.query(sql, values);
      if (!rows[0]) return 'job_not_open';
      const job = await readOwnJob(tx, id);
      // The saved row, so that two edits at once cannot each pass alone. Cancelling is never checked.
      const field = input && addressInText(job);
      if (field) throw new AddressRefused(field);
      return job;
    }).catch((error: unknown): JobMutation => {
      if (error instanceof AddressRefused) return { kind: 'address_in_text', field: error.field };
      if (error instanceof DbError && error.constraint === 'jobs_applicant_cap_covers_workers') return { kind: 'limit_too_low' };
      throw error;
    });
  }
}
