import { RECOMMENDATIONS_LIMIT, type Job, type OpenJobDetail, type OpenJobsPage } from '@jeeker/shared';

import { scoreMatch } from '../matching/score';

import type { JobChanges, JobRepository, NewJob, OpenJobPoint, OpenJobsQuery } from './job.repository';

/**
 * Job business rules, with no HTTP in it. Routes check can() and validate the input first.
 * Never log a job: the address and description are personal data.
 */
export class JobService {
  constructor(private readonly jobs?: JobRepository) {}

  /** False in production until the database is wired in. */
  get available() {
    return Boolean(this.jobs);
  }

  categories(userId: string) {
    return this.jobs!.listCategories(userId);
  }

  /**
   * Saves the job, held for review when its category needs it. `userId` must be the authenticated
   * client's own id. 'unknown_category' means the category does not exist or is not active.
   * Flagged-word review is not decided (docs/decisions.md), so only the category holds a job back.
   */
  async post(userId: string, input: Omit<NewJob, 'status'>): Promise<Job | 'unknown_category'> {
    const category = await this.jobs!.findCategory(userId, input.category_id);
    if (!category) return 'unknown_category';
    const job = await this.jobs!.create(userId, { ...input, status: category.needs_review ? 'in_review' : 'open' });
    // Notifications go here, once the adapters exist: notifyAdmins(job) when in_review, else notifyWorkersNear(job).
    return job;
  }

  async browse(userId: string, query: OpenJobsQuery): Promise<OpenJobsPage> {
    const rows = await this.jobs!.listOpen(userId, { ...query, limit: query.limit + 1 });
    const page = rows.slice(0, query.limit);
    const last = rows.length > query.limit ? page.at(-1) : undefined;
    const next_cursor = last ? Buffer.from(JSON.stringify({
      urgent: last.urgent, distance_m: last.distance_m, id: last.id,
    })).toString('base64url') : null;
    return {
      jobs: page,
      next_cursor,
    };
  }

  async recommend(userId: string, now: number) {
    const candidates = await this.jobs!.listRecommendationCandidates(userId, now);
    const jobs = candidates
      .map(({ job, match }) => ({ job, score: scoreMatch(match) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score
        || a.job.starts_at.localeCompare(b.job.starts_at) || a.job.id.localeCompare(b.job.id))
      .slice(0, RECOMMENDATIONS_LIMIT)
      .map(({ job }) => job);
    return { jobs };
  }

  async openDetail(userId: string, id: string, point: OpenJobPoint): Promise<OpenJobDetail | null> {
    const job = await this.jobs!.findOpen(userId, id, point);
    // ponytail: always null until reviews exist. Fill from the reviews aggregate then.
    return job ? { ...job, client_rating: null } : null;
  }

  async apply(userId: string, id: string, note: string | null) {
    const application = await this.jobs!.apply(userId, id, note);
    return typeof application === 'string' ? application : { application };
  }

  listApplications(userId: string) {
    return this.jobs!.listApplications(userId);
  }

  findWorkerApplicationOwner(userId: string, id: string) {
    return this.jobs!.findWorkerApplicationOwner(userId, id);
  }

  withdrawApplication(userId: string, id: string) {
    return this.jobs!.withdrawApplication(userId, id);
  }

  list(userId: string) {
    return this.jobs!.listOwn(userId);
  }

  findOwn(userId: string, id: string) {
    return this.jobs!.findOwn(userId, id);
  }

  detail(userId: string, id: string) {
    return this.jobs!.detail(userId, id);
  }

  applicants(userId: string, id: string) {
    return this.jobs!.applicants(userId, id);
  }

  findApplicationOwner(userId: string, id: string) {
    return this.jobs!.findApplicationOwner(userId, id);
  }

  rejectApplication(userId: string, id: string) {
    return this.jobs!.rejectApplication(userId, id);
  }

  setShortlisted(userId: string, id: string, shortlisted: boolean) {
    return this.jobs!.setShortlisted(userId, id, shortlisted);
  }

  update(userId: string, id: string, input: JobChanges) {
    return this.jobs!.updateOwn(userId, id, input);
  }

  cancel(userId: string, id: string) {
    return this.jobs!.cancelOwn(userId, id);
  }
}
