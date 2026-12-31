import { randomUUID } from 'node:crypto';

import { addressInText, MY_APPLICATIONS_LIMIT, URGENT_WINDOW_MS, WEEK_DAYS, type Category, type Job, type JobApplication, type MyApplication, type MyOffering, type OpenJob } from '@jeeker/shared';

import type { InMemoryBlockRepository } from '../blocks/block.repository.fake';
import type { MatchInput } from '../matching/score';
import type { UserRepository } from '../accounts/user.repository';
import { normalizeAvailability } from '../offerings/offering.input';
import type { SavedOffering } from '../offerings/offering.repository.fake';
import type { ApplyResult, DraftFactsResult, JobApplicantRow, JobChanges, JobMutation, JobRecommendationCandidate, JobRepository, NewJob, OpenJobCursor, OpenJobPoint, OpenJobsQuery, RejectResult, RequirementSource, ShortlistResult, WithdrawResult } from './job.repository';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';

function publicJob(row: SavedJob): Job {
  const job: Job & Partial<Pick<SavedJob, 'client_id' | 'accepting_applications'>> = { ...row };
  delete job.client_id;
  delete job.accepting_applications;
  return job;
}

type SavedJob = Job & { client_id: string; accepting_applications: boolean };
/** `facts` overrides the scoring defaults in tests: next door, any day, no cancellations. */
type ScoredOffering = SavedOffering & { facts?: Partial<MatchInput>; nextDoor?: boolean };

type SavedApplication = Pick<JobApplication, 'job_id' | 'status'> & { worker_id: string }
  & Partial<Pick<JobApplication, 'id' | 'note' | 'created_at'> & { offering_id: string; shortlisted: boolean }>;

function offeringDetails({ rate_cents, currency, jobs_completed, rating_avg }: MyOffering): MyOffering {
  return { rate_cents, currency, jobs_completed, rating_avg };
}

const isOpenFor = (job: SavedJob, userId: string, now: number) =>
  job.status === 'open' && job.client_id !== userId && Date.parse(job.starts_at) > now;

const compare = (a: OpenJobCursor, b: OpenJobCursor) =>
  Number(b.urgent) - Number(a.urgent) || a.distance_m - b.distance_m || a.id.localeCompare(b.id);

/** `place` is the other person's, so it is measured from its public point. */
function distanceMetres(place: Job['location'], b: Job['location']) {
  const a = { lat: Math.round(place.lat * 100) / 100, lng: Math.round(place.lng * 100) / 100 };
  // Spherical approximation for test and local fixtures. Production uses the PostGIS spheroid.
  const radians = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * radians / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((a.lng - b.lng) * radians / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryJobRepository implements JobRepository {
  /** Saved jobs with their owner, so tests can check what was stored. */
  readonly jobs: SavedJob[] = [];

  readonly applications: SavedApplication[] = [];
  readonly bookings: {
    job_id: string; status: string; id?: string; application_id?: string; funded_at?: string;
  }[] = [];

  constructor(
    private readonly categories: (Omit<Category, 'requirements'> & { is_active?: boolean })[] = [],
    private readonly now = Date.now,
    private readonly users?: Pick<UserRepository, 'findById'>,
    private readonly offerings: ScoredOffering[] = [],
    private readonly notifications?: Pick<InMemoryNotificationRepository, 'add'>,
    private readonly blocks?: Pick<InMemoryBlockRepository, 'isBlockedBetween'>,
    private readonly requirements?: RequirementSource,
  ) {}

  /** `facts` overrides the scoring defaults: next door, any day, no cancellations. */
  seedOffering(workerId: string, categoryId: string, offering: MyOffering, isActive = true, facts: Partial<MatchInput> = {}, baseLocation?: Job['location']) {
    this.offerings.push({
      ...offering,
      id: randomUUID(),
      worker_id: workerId,
      category_id: categoryId,
      category_name: this.categories.find((category) => category.id === categoryId)?.name ?? '',
      base_location: baseLocation ?? { lat: 0, lng: 0 },
      nextDoor: !baseLocation,
      max_distance_km: 25,
      availability: { days: [] },
      is_active: isActive,
      facts,
    });
  }

  private activeOffering(workerId: string, categoryId: string) {
    return this.offerings.find((offering) =>
      offering.worker_id === workerId && offering.category_id === categoryId && offering.is_active);
  }

  private hasApplication(workerId: string, jobId: string) {
    return this.applications.some((application) => application.job_id === jobId && application.worker_id === workerId);
  }

  private isFull(job: SavedJob): boolean {
    return job.applicant_cap != null && this.applications.filter((application) =>
      application.job_id === job.id && application.status !== 'withdrawn').length >= job.applicant_cap;
  }

  async listCategories(userId = ''): Promise<Category[]> {
    return Promise.all(this.categories.filter((c) => c.is_active !== false).map(async ({ id, name, needs_review }) => ({
      id, name, needs_review,
      requirements: (await this.requirements?.requirementsFor(userId, id) ?? []).map(({ name }) => name),
    })));
  }

  async findCategory(userId: string, id: string) {
    return (await this.listCategories(userId)).find((c) => c.id === id) ?? null;
  }

  async create(clientId: string, job: NewJob) {
    const saved = { ...job, area: job.area ?? null, applicant_cap: job.applicant_cap ?? null, id: randomUUID(), created_at: new Date().toISOString(), client_id: clientId, accepting_applications: true };
    this.jobs.push(saved);
    return publicJob(saved);
  }

  async listOpen(userId: string, query: OpenJobsQuery) {
    const { q, cursor, limit, now, category_id, max_distance_km, starts_after, starts_before, min_price_cents } = query;
    const matches = q.toLowerCase();
    return this.jobs
      .filter((job) => {
        const starts = Date.parse(job.starts_at);
        return isOpenFor(job, userId, now) && !this.isFull(job)
          && (job.title.toLowerCase().includes(matches) || job.description.toLowerCase().includes(matches))
          && (category_id === undefined || job.category_id === category_id)
          && (starts_after === undefined || starts >= Date.parse(starts_after))
          && (starts_before === undefined || starts < Date.parse(starts_before))
          && (min_price_cents === undefined || job.price_cents >= min_price_cents);
      })
      .map((job) => ({ job, distance: distanceMetres(job.location, query) }))
      .filter(({ distance }) => max_distance_km === undefined || Math.round(distance / 1000) * 1000 <= max_distance_km * 1000)
      .map(({ job, distance }) => this.toOpenJob(job, now, distance))
      .filter((job) => !cursor || compare(job, cursor) > 0)
      .sort(compare)
      .slice(0, limit);
  }

  async listRecommendationCandidates(userId: string, now: number): Promise<JobRecommendationCandidate[]> {
    const candidates: JobRecommendationCandidate[] = [];
    for (const job of this.jobs) {
      if (!isOpenFor(job, userId, now) || !job.accepting_applications || this.isFull(job) || this.hasApplication(userId, job.id)) continue;
      const offering = this.activeOffering(userId, job.category_id);
      if (!offering || this.blocks?.isBlockedBetween(userId, job.client_id)) continue;
      const distance = offering.nextDoor ? 0 : distanceMetres(job.location, offering.base_location);
      const { days } = normalizeAvailability(offering.availability);
      const ratings = this.offerings
        .filter((row) => row.category_id === job.category_id && row.is_active)
        .flatMap((row) => row.rating_avg === null ? [] : [row.rating_avg]);
      const categoryAverageRating = ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null;
      candidates.push({
        job: this.toOpenJob(job, now, distance),
        requirements: await this.requirements?.requirementsFor(userId, job.category_id) ?? [],
        match: {
          maxDistanceKm: offering.max_distance_km, availableDays: days.length ? days : [...WEEK_DAYS],
          ratingAvg: offering.rating_avg, categoryAverageRating, jobsCompleted: offering.jobs_completed, cancellations: 0,
          ...offering.facts, sameCategory: true, distanceKm: distance / 1000, jobStartsAt: new Date(job.starts_at),
        },
      });
    }
    return candidates;
  }

  async findOpen(userId: string, id: string, point: OpenJobPoint) {
    const job = this.jobs.find((row) => row.id === id && isOpenFor(row, userId, point.now));
    if (!job) return null;
    const offering = this.activeOffering(userId, job.category_id);
    const my_offering = offering ? offeringDetails(offering) : null;
    const application = this.applications.find((row) => row.job_id === id && row.worker_id === userId);
    return {
      ...this.toOpenJob(job, point.now, distanceMetres(job.location, point)),
      requirements: await this.requirements?.requirementsFor(userId, job.category_id) ?? [],
      applications_closed: !job.accepting_applications || this.isFull(job),
      client_rating: null, applied: !!application, ...(application?.id && { application_id: application.id }), my_offering,
    };
  }

  async apply(userId: string, jobId: string, note: string | null): Promise<ApplyResult> {
    const job = this.jobs.find((row) => row.id === jobId);
    if (!job || job.client_id === userId) return 'not_found';
    if (this.blocks?.isBlockedBetween(userId, job.client_id)) return 'blocked';
    if (!isOpenFor(job, userId, this.now())) return 'job_not_open';
    if (this.hasApplication(userId, jobId)) return 'already_applied';
    if (!job.accepting_applications || this.isFull(job)) return 'applications_closed';
    const offering = this.activeOffering(userId, job.category_id);
    if (!offering) return 'offering_missing';
    const names = await this.missingRequirements(userId, job.category_id);
    if (names.length) return { kind: 'requirement_missing', names };
    const account = await this.users?.findById(userId);
    if (!account?.emailVerified) return 'email_unverified';
    if (!Boolean(account.phone)) return 'phone_required';
    const application: JobApplication = {
      id: randomUUID(), job_id: jobId, status: 'pending', note, created_at: new Date(this.now()).toISOString(),
    };
    const saved = { ...application, worker_id: userId, offering_id: offering.id };
    this.applications.push(saved);
    await this.notifications?.add({
      userId: job.client_id, kind: 'application', path: `/jobs/${jobId}/applicants`, params: { job_title: job.title },
    });
    return application;
  }

  async draftFacts(userId: string, jobId: string): Promise<DraftFactsResult> {
    const job = this.jobs.find((row) => row.id === jobId);
    if (!job || job.client_id === userId) return 'not_found';
    if (this.blocks?.isBlockedBetween(userId, job.client_id)) return 'blocked';
    if (!isOpenFor(job, userId, this.now())) return 'job_not_open';
    if (this.hasApplication(userId, jobId)) return 'already_applied';
    if (!job.accepting_applications || this.isFull(job)) return 'applications_closed';
    const offering = this.activeOffering(userId, job.category_id);
    if (!offering) return 'offering_missing';
    const names = await this.missingRequirements(userId, job.category_id);
    if (names.length) return { kind: 'requirement_missing', names };
    const { jobs_completed, rating_avg } = offering;
    return { title: job.title, category_name: offering.category_name, jobs_completed, rating_avg };
  }

  private async missingRequirements(userId: string, categoryId: string) {
    const requirements = await this.requirements?.requirementsFor(userId, categoryId) ?? [];
    return requirements.filter(({ status }) => status !== 'approved').map(({ name }) => name);
  }

  private toOpenJob(job: Job, now: number, distance: number): OpenJob {
    const { id, category_id, title, description, starts_at, price_cents, currency, workers_needed, area } = job;
    return {
      id, category_id, title, description, starts_at, price_cents, currency, workers_needed, area,
      category_name: this.categories.find((category) => category.id === category_id)!.name,
      urgent: Date.parse(starts_at) <= now + URGENT_WINDOW_MS,
      distance_m: Math.round(distance / 1000) * 1000,
    };
  }

  async listApplications(workerId: string): Promise<MyApplication[]> {
    return this.applications
      .filter((row) => row.worker_id === workerId && row.id && row.created_at)
      .sort((a, b) => b.created_at!.localeCompare(a.created_at!) || b.id!.localeCompare(a.id!))
      .slice(0, MY_APPLICATIONS_LIMIT)
      .flatMap(({ id, job_id, status, created_at, note }) => {
        const job = this.jobs.find((row) => row.id === job_id);
        if (!job) return [];
        const { title, starts_at, area } = job;
        const booking = status === 'hired' ? this.bookings
          .filter((row) => row.application_id === id && row.job_id === job_id && row.id && row.funded_at)
          .sort((a, b) => b.funded_at!.localeCompare(a.funded_at!) || b.id!.localeCompare(a.id!))[0] : undefined;
        return [{
          id: id!, status, created_at: created_at!, note: note ?? null,
          job: { id: job.id, title, starts_at, area }, ...(booking?.id && { booking_id: booking.id }),
        }];
      });
  }

  async findWorkerApplicationOwner(workerId: string, id: string) {
    const application = this.applications.find((row) => row.id === id && row.worker_id === workerId);
    return application ? { worker_id: application.worker_id } : null;
  }

  async withdrawApplication(workerId: string, id: string): Promise<WithdrawResult> {
    const application = this.applications.find((row) => row.id === id && row.worker_id === workerId);
    if (!application?.created_at) return 'not_found';
    if (application.status === 'hired') return 'already_hired';
    if (application.status !== 'pending') return 'not_pending';
    if (this.bookings.some((row) => row.application_id === id && row.status === 'awaiting_payment')) return 'booking_pending';
    application.status = 'withdrawn';
    const { job_id, status, note, created_at } = application;
    return { id, job_id, status, note: note ?? null, created_at };
  }

  async listOwn(clientId: string) {
    return this.jobs.filter((job) => job.client_id === clientId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
      .map(({ id, title, starts_at, price_cents, currency, status, area }) => ({ id, title, starts_at, price_cents, currency, status, area }));
  }

  async findOwn(clientId: string, id: string) {
    return this.owned(clientId, id) ? { client_id: clientId } : null;
  }

  async detail(clientId: string, id: string) {
    const row = this.owned(clientId, id);
    if (!row) return null;
    return {
      ...publicJob(row),
      category_name: this.categories.find((category) => category.id === row.category_id)!.name,
      applicant_count: this.applications.filter((a) => a.job_id === id && a.status !== 'withdrawn').length,
      has_booking: this.hasBooking(id),
    };
  }

  async applicants(clientId: string, jobId: string): Promise<JobApplicantRow[]> {
    if (!this.owned(clientId, jobId)) return [];
    const cards: JobApplicantRow[] = [];
    for (const application of this.applications) {
      const { id, job_id, status, note, created_at, worker_id, offering_id } = application;
      if (job_id !== jobId || status === 'withdrawn' || !id || !created_at) continue;
      const offering = this.offerings.find((item) => item.id === offering_id);
      if (!offering) continue;
      const job = this.jobs.find((item) => item.id === jobId)!;
      const worker = await this.users?.findById(worker_id);
      cards.push({
        application_id: id,
        status,
        shortlisted: application.shortlisted ?? false,
        note: note ?? null,
        applied_at: created_at,
        worker: {
          id: worker_id,
          first_name: worker?.firstName ?? null,
          id_verified: worker?.idVerified ?? false,
          photo_path: worker?.photoPath ?? null,
        },
        offering: offeringDetails(offering),
        category_name: this.categories.find((category) => category.id === job.category_id)!.name,
        match: {
          sameCategory: offering.category_id === job.category_id, distanceKm: 0, maxDistanceKm: 25,
          availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], jobStartsAt: new Date(job.starts_at),
          ratingAvg: offering.rating_avg, categoryAverageRating: null,
          jobsCompleted: offering.jobs_completed, cancellations: 0, ...offering.facts,
        },
      });
    }
    return cards; // the route ranks them
  }

  private ownApplication(clientId: string, id: string) {
    return this.applications.find((row) => row.id === id && this.owned(clientId, row.job_id));
  }

  async findApplicationOwner(clientId: string, id: string) {
    return this.ownApplication(clientId, id) ? { client_id: clientId } : null;
  }

  async setShortlisted(clientId: string, id: string, shortlisted: boolean): Promise<ShortlistResult> {
    const application = this.ownApplication(clientId, id);
    if (!application) return 'not_found';
    if (shortlisted && this.blocks?.isBlockedBetween(clientId, application.worker_id)) return 'blocked';
    if (application.status !== 'pending') return 'application_not_pending';
    application.shortlisted = shortlisted;
    return { id, shortlisted };
  }

  async rejectApplication(clientId: string, id: string): Promise<RejectResult> {
    const application = this.ownApplication(clientId, id);
    if (!application) return 'not_found';
    if (application.status !== 'pending' && application.status !== 'rejected') return 'application_not_pending';
    application.status = 'rejected';
    application.shortlisted = false;
    return { id, status: 'rejected' };
  }

  async updateOwn(clientId: string, id: string, input: JobChanges): Promise<JobMutation> {
    return this.change(clientId, id, input);
  }

  async cancelOwn(clientId: string, id: string): Promise<JobMutation> {
    return this.change(clientId, id, { status: 'cancelled' });
  }

  cancel(job: SavedJob) {
    job.status = 'cancelled';
    for (const application of this.applications) {
      if (application.job_id === job.id && application.status === 'pending') {
        application.status = 'closed';
        application.shortlisted = false;
      }
    }
  }

  private owned(clientId: string, id: string) {
    return this.jobs.find((job) => job.client_id === clientId && job.id === id);
  }

  private hasBooking(id: string) {
    return this.bookings.some((booking) => booking.job_id === id && booking.status !== 'cancelled' && booking.status !== 'refunded');
  }

  private change(clientId: string, id: string, input: JobChanges | { status: 'cancelled' }): JobMutation {
    const row = this.owned(clientId, id);
    if (!row) return 'not_found';
    if (this.hasBooking(id) || (row.status !== 'open' && (row.status !== 'in_review' || 'status' in input))) return 'job_not_open';
    if ('status' in input) this.cancel(row);
    else {
      const changed = { ...row, ...input };
      if (changed.applicant_cap != null && changed.applicant_cap < changed.workers_needed) return { kind: 'limit_too_low' };
      const field = addressInText(changed);
      if (field) return { kind: 'address_in_text', field };
      Object.assign(row, input);
    }
    return publicJob(row);
  }
}
