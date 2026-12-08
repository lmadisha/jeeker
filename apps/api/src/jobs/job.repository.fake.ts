import { randomUUID } from 'node:crypto';

import { URGENT_WINDOW_MS, type Category, type Job, type JobUpdate, type OpenJob } from '@jeeker/shared';

import type { JobMutation, JobRepository, NewJob, OpenJobCursor, OpenJobsQuery } from './job.repository';

function publicJob(row: Job & { client_id: string }): Job {
  const job: Job & { client_id?: string } = { ...row };
  delete job.client_id;
  return job;
}

const compare = (a: OpenJobCursor, b: OpenJobCursor) =>
  Number(b.urgent) - Number(a.urgent) || a.distance_m - b.distance_m || a.id.localeCompare(b.id);

function distanceMetres(a: Job['location'], b: Job['location']) {
  // Spherical approximation for test and local fixtures. Production uses the PostGIS spheroid.
  const radians = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * radians / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin((a.lng - b.lng) * radians / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Fake for tests and local development without a database. Never imported by the production entry. */
export class InMemoryJobRepository implements JobRepository {
  /** Saved jobs with their owner, so tests can check what was stored. */
  readonly jobs: (Job & { client_id: string })[] = [];

  readonly applications: { job_id: string; status: string }[] = [];
  readonly bookings: { job_id: string; status: string }[] = [];

  constructor(private readonly categories: (Category & { is_active?: boolean })[] = []) {}

  async listCategories() {
    return this.categories.filter((c) => c.is_active !== false).map(({ id, name, needs_review }) => ({ id, name, needs_review }));
  }

  async findCategory(_userId: string, id: string) {
    return (await this.listCategories()).find((c) => c.id === id) ?? null;
  }

  async create(clientId: string, job: NewJob) {
    const saved = { ...job, id: randomUUID(), created_at: new Date().toISOString(), client_id: clientId };
    this.jobs.push(saved);
    return { ...job, id: saved.id, created_at: saved.created_at };
  }

  async listOpen(userId: string, { lat, lng, q, cursor, limit, now }: OpenJobsQuery) {
    const matches = q.toLowerCase();
    return this.jobs
      .filter((job) => job.status === 'open' && job.client_id !== userId && Date.parse(job.starts_at) > now
        && (job.title.toLowerCase().includes(matches) || job.description.toLowerCase().includes(matches)))
      .map(({ id, category_id, title, description, starts_at, price_cents, currency, workers_needed, location }): OpenJob => ({
        id, category_id, title, description, starts_at, price_cents, currency, workers_needed,
        category_name: this.categories.find((category) => category.id === category_id)!.name,
        urgent: Date.parse(starts_at) <= now + URGENT_WINDOW_MS,
        distance_m: Math.round(distanceMetres(location, { lat, lng }) / 100) * 100,
      }))
      .filter((job) => !cursor || compare(job, cursor) > 0)
      .sort(compare)
      .slice(0, limit);
  }

  async listOwn(clientId: string) {
    return this.jobs.filter((job) => job.client_id === clientId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
      .map(({ id, title, starts_at, price_cents, currency, status }) => ({ id, title, starts_at, price_cents, currency, status }));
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

  async updateOwn(clientId: string, id: string, input: JobUpdate): Promise<JobMutation> {
    return this.change(clientId, id, input);
  }

  async cancelOwn(clientId: string, id: string): Promise<JobMutation> {
    return this.change(clientId, id, { status: 'cancelled' });
  }

  private owned(clientId: string, id: string) {
    return this.jobs.find((job) => job.client_id === clientId && job.id === id);
  }

  private hasBooking(id: string) {
    return this.bookings.some((booking) => booking.job_id === id);
  }

  private change(clientId: string, id: string, input: JobUpdate | { status: 'cancelled' }): JobMutation {
    const row = this.owned(clientId, id);
    if (!row) return 'not_found';
    if (this.hasBooking(id) || (row.status !== 'open' && (row.status !== 'in_review' || 'status' in input))) return 'job_not_open';
    Object.assign(row, input);
    return publicJob(row);
  }
}
