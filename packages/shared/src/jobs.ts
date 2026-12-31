import { calendarDayLabel, localDateValue } from './calendar';
import {
  type APPLICATION_STATUSES,
  FEE_RATE_BPS,
  JOB_CURRENCY,
  MAX_JOB_PRICE_CENTS,
  OFFERING_MAX_DISTANCE_KM,
  OFFERING_MAX_RATE_CENTS,
  OPEN_JOBS_MAX_MIN_PRICE_CENTS,
} from './constants';

/** The fee the client pays on top of the price, in whole cents. Integer maths only; halves round up. */
export function feeCents(priceCents: number): number {
  return Math.floor((priceCents * FEE_RATE_BPS + 5000) / 10_000);
}

export type JobStatus = 'in_review' | 'open' | 'filled' | 'completed' | 'cancelled' | 'expired';

/** One row of GET /v1/categories. */
export interface Category {
  id: string;
  name: string;
  needs_review: boolean;
  requirements: string[];
}

/** The body of POST /v1/jobs. `starts_at` is ISO 8601. */
export interface JobInput {
  category_id: string;
  title: string;
  description: string;
  starts_at: string;
  location: { lat: number; lng: number };
  address: string;
  area?: string;
  price_cents: number;
  currency: 'ZAR';
  workers_needed: number;
  /** How many people may apply. Null means no limit. Missing in copies that were saved offline before #81. */
  applicant_cap?: number | null;
}

/** The 201 body of POST /v1/jobs: the client's own job. */
export interface Job extends Omit<JobInput, 'area'> {
  area: string | null;
  id: string;
  status: JobStatus;
  created_at: string;
}

/** "R1,150" or "R172.50" from whole cents. Integer maths only: no floats near money. */
export function formatMoney(cents: number, currency: string = JOB_CURRENCY): string {
  const whole = Math.floor(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');
  return `${currency === JOB_CURRENCY ? 'R' : `${currency} `}${whole}${cents % 100 ? `.${String(cents % 100).padStart(2, '0')}` : ''}`;
}

/** Cents from what a person types as rands: "250" or "250.5" or "250.50". Null for anything else, zero included. */
export function randsToCents(input: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= MAX_JOB_PRICE_CENTS ? cents : null;
}

/** Whole cents back to the text randsToCents reads: 15050 -> '150.50', 20000 -> '200'. */
export function centsToRands(cents: number): string {
  const rands = String((cents - (cents % 100)) / 100);
  return cents % 100 ? `${rands}.${String(cents % 100).padStart(2, '0')}` : rands;
}

/** An ISO instant from a local date (YYYY-MM-DD) and time (HH:mm) as typed. Null when either is not a real moment. */
export function localToIso(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, day, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  const local = new Date(y, mo - 1, day, h, mi);
  const real = local.getFullYear() === y && local.getMonth() === mo - 1 && local.getDate() === day && h < 24 && mi < 60;
  return real ? local.toISOString() : null;
}

/** Only these fields may be sent to PATCH /v1/jobs/{id}. */
export type JobUpdate = Partial<Pick<JobInput,
  'title' | 'description' | 'starts_at' | 'location' | 'address' | 'area' | 'price_cents' | 'workers_needed' | 'applicant_cap'
>>;

export type JobSummary = Pick<Job, 'id' | 'title' | 'starts_at' | 'price_cents' | 'currency' | 'status' | 'area'>;

/** A worker's open job result, with distance in whole kilometres from the job's public point. */
export type OpenJob = Pick<Job, 'id' | 'category_id' | 'title' | 'description' | 'starts_at'
  | 'price_cents' | 'currency' | 'workers_needed' | 'area'> & {
  category_name: string;
  urgent: boolean;
  distance_m: number;
};

/** Why a job is recommended. `rules` reasons are built from the score and rendered from i18n. */
export type JobReason =
  | { source: 'ai'; text: string }
  | { source: 'rules'; code: 'near_you'; params: { distance_m: number } }
  | { source: 'rules'; code: 'matches_category'; params: { category: string } };

/** Why an applicant is ranked where they are. The AI only explains: the order is rule-based. */
export type ApplicantReason =
  | { source: 'ai'; text: string }
  | { source: 'rules'; code: 'close_by'; params: { distance_m: number } }
  | { source: 'rules'; code: 'well_rated'; params: { rating: number } }
  | { source: 'rules'; code: 'experienced'; params: { count: number } }
  | { source: 'rules'; code: 'new_worker'; params: Record<string, never> };

export type RecommendedJob = OpenJob & { reason: JobReason; requirements: JobRequirement[] };
export type OpenJobCard = Pick<OpenJob, 'id' | 'title' | 'category_name' | 'starts_at'
  | 'price_cents' | 'currency' | 'distance_m' | 'urgent' | 'area'>;
export type RecommendedJobCard = OpenJobCard & Pick<RecommendedJob, 'reason' | 'requirements'>;

export interface JobApplication {
  id: string;
  job_id: string;
  status: (typeof APPLICATION_STATUSES)[number];
  note: string | null;
  created_at: string;
}

/** POST /v1/jobs/{id}/draft-note (FR-25). A suggestion only: nothing is sent until the worker applies. */
export interface ApplicationDraft {
  note: string;
  source: 'ai' | 'template';
}

/** One entry in the signed-in worker's application history. */
export interface MyApplication extends Omit<JobApplication, 'job_id'> {
  job: Pick<Job, 'id' | 'title' | 'starts_at' | 'area'>;
  booking_id?: string;
}

/** Where a W-06 row opens: the booking once hired, the open job while pending, otherwise nowhere (closed jobs have no public page). */
export function myApplicationHref(row: Pick<MyApplication, 'status' | 'job' | 'booking_id'>, now: number): string | null {
  if (row.status === 'hired') return row.booking_id ? `/bookings/${row.booking_id}` : null;
  return row.status === 'pending' && Date.parse(row.job.starts_at) > now ? `/browse/${row.job.id}` : null;
}

export interface MyOffering {
  /** Null until the worker sets a rate. */
  rate_cents: number | null;
  currency: string;
  jobs_completed: number;
  rating_avg: number | null;
}

/** One card from GET /v1/jobs/{id}/applicants, scoped to the job owner. */
export interface JobApplicant {
  application_id: string;
  status: Exclude<JobApplication['status'], 'withdrawn'>;
  shortlisted: boolean;
  note: string | null;
  applied_at: string;
  worker: { id: string; first_name: string | null; id_verified: boolean; photo_url: string | null };
  offering: MyOffering;
  reason: ApplicantReason;
}

/** What the signed-in worker holds for one active requirement of the job's category. */
export interface JobRequirement {
  id: string;
  name: string;
  status: 'approved' | 'pending' | 'needed';
}

export type OpenJobDetail = OpenJob & {
  requirements: JobRequirement[];
  client_rating: number | null;
  applied: boolean;
  application_id?: string;
  /** True at the client's limit or while applications are paused. Missing in copies that were saved offline before #81. */
  applications_closed?: boolean;
  my_offering: MyOffering | null;
};

export interface OpenJobsFilters {
  category_id?: string;
  max_distance_km?: number;
  starts_after?: string;
  starts_before?: string;
  min_price_cents?: number;
}

export interface OpenJobsFilterDraft {
  category: string;
  distance: string;
  date: '' | 'today' | 'week';
  minimumPay: string;
}

export const emptyOpenJobsFilterDraft: OpenJobsFilterDraft = {
  category: '', distance: '', date: '', minimumPay: '',
};

export function openJobsFilters(draft: OpenJobsFilterDraft, now = new Date()): OpenJobsFilters | null {
  const minimum = draft.minimumPay.trim();
  if (minimum && !/^\d+$/.test(minimum)) return null;
  const cents = minimum ? Number.parseInt(minimum, 10) * 100 : undefined;
  if (cents !== undefined && cents > OPEN_JOBS_MAX_MIN_PRICE_CENTS) return null;

  const filters: OpenJobsFilters = {};
  if (draft.category) filters.category_id = draft.category;
  if (draft.distance) filters.max_distance_km = Number(draft.distance);
  if (cents !== undefined) filters.min_price_cents = cents;
  // ponytail: presets only. Add a custom date range when requested.
  if (draft.date === 'today') {
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    filters.starts_before = midnight.toISOString();
  } else if (draft.date === 'week') {
    filters.starts_before = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return filters;
}

export interface OpenJobsPage<JobRow = OpenJob> {
  jobs: JobRow[];
  next_cursor: string | null;
}

export interface JobDetail extends Job {
  applicant_count: number;
  /** True while a live booking locks editing and cancelling. Cancelled and refunded bookings do not count. */
  has_booking: boolean;
  category_name: string;
}

/** Local date and time for the shared job form and summaries. */
export function jobLocalTime(instant: string): string {
  const date = new Date(instant);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatJobStart(start: string): string {
  return `${localDateValue(new Date(start))} ${jobLocalTime(start)}`;
}

/** "Sat 14 Nov, 19:00" in local time, for job rows. */
export function jobStartLabel(start: string): string {
  return `${calendarDayLabel(localDateValue(new Date(start)))}, ${jobLocalTime(start)}`;
}

export function jobEditChanges(job: Job, input: JobInput): JobUpdate {
  const changes: JobUpdate = {};
  if (input.title !== job.title) changes.title = input.title;
  if (input.description !== job.description) changes.description = input.description;
  if (input.starts_at !== job.starts_at) changes.starts_at = input.starts_at;
  if (input.address !== job.address) changes.address = input.address;
  if (input.area !== undefined && input.area !== (job.area ?? '')) changes.area = input.area;
  if (input.location.lat !== job.location.lat || input.location.lng !== job.location.lng) changes.location = input.location;
  if (input.price_cents !== job.price_cents) changes.price_cents = input.price_cents;
  if (input.workers_needed !== job.workers_needed) changes.workers_needed = input.workers_needed;
  if (input.applicant_cap !== undefined && input.applicant_cap !== (job.applicant_cap ?? null)) changes.applicant_cap = input.applicant_cap;
  return changes;
}

export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

/** One row of GET /v1/me/offerings and the body of PUT /v1/me/offerings/{categoryId}. */
export interface Offering extends MyOffering {
  id: string;
  category_id: string;
  category_name: string;
  base_location: { lat: number; lng: number };
  max_distance_km: number;
  availability: { days: WeekDay[] };
  is_active: boolean;
}

export interface OfferingMedia {
  id: string;
  kind: 'photo' | 'clip';
  url: string;
}

export interface OfferingWithMedia extends Offering {
  media: OfferingMedia[];
}

export interface OfferingInput {
  rate_cents: number | null;
  currency: string;
  base_location: { lat: number; lng: number };
  max_distance_km: number;
  availability: { days: WeekDay[] };
  is_active?: boolean;
}

export interface OfferingDraft {
  /** Rands as typed. Blank means no rate set yet. */
  rate: string;
  lat?: number;
  lng?: number;
  /** Whole km as typed. */
  km: string;
  days: WeekDay[];
  active: boolean;
}

/** Adds the day when absent, removes it when present, keeping week order. */
export function toggleDay(days: readonly WeekDay[], day: WeekDay): WeekDay[] {
  return WEEK_DAYS.filter((d) => (d === day ? !days.includes(d) : days.includes(d)));
}

/** The PUT body from what a worker typed. Rands are parsed as text into cents, never as floats. Null when anything is missing or invalid. */
export function offeringInputFrom(draft: OfferingDraft): OfferingInput | null {
  const typed = draft.rate.trim();
  const rate = typed ? randsToCents(typed) : null;
  const km = /^\d{1,4}$/.test(draft.km) ? Number(draft.km) : 0;
  if (
    (typed && (rate === null || rate > OFFERING_MAX_RATE_CENTS)) ||
    km < 1 ||
    km > OFFERING_MAX_DISTANCE_KM
  )
    return null;
  if (draft.lat === undefined || draft.lng === undefined || !draft.days.length) return null;
  return {
    rate_cents: rate,
    currency: JOB_CURRENCY,
    base_location: { lat: draft.lat, lng: draft.lng },
    max_distance_km: km,
    availability: { days: WEEK_DAYS.filter((d) => draft.days.includes(d)) },
    is_active: draft.active,
  };
}
