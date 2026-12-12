import {
  AI_REASON_JOBS,
  AI_REASON_MAX_CHARS,
  AI_REASON_TIMEOUT_MS,
  REASON_NEAR_M,
  RECOMMENDATIONS_LIMIT,
  type Job,
  type JobReason,
  type OpenJob,
  type OpenJobDetail,
  type OpenJobsPage,
  type RecommendedJob,
} from '@jeeker/shared';

import type { AiAdapter } from '../adapters/ai';
import { scoreMatch } from '../matching/score';

import type { JobChanges, JobRepository, NewJob, OpenJobPoint, OpenJobsQuery } from './job.repository';

function rulesReason(job: OpenJob): JobReason {
  return job.distance_m <= REASON_NEAR_M
    ? { source: 'rules', code: 'near_you', params: { distance_m: job.distance_m } }
    : { source: 'rules', code: 'matches_category', params: { category: job.category_name } };
}

/**
 * Job business rules, with no HTTP in it. Routes check can() and validate the input first.
 * Never log a job: the address and description are personal data.
 */
export class JobService {
  constructor(
    private readonly jobs?: JobRepository,
    /** Optional: without it, or when it fails, every reason is built from the rules. */
    private readonly ai?: AiAdapter,
  ) {}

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
    const aiReasons = await this.aiReasons(
      jobs.slice(0, AI_REASON_JOBS), [...new Set(candidates.map(({ job }) => job.category_name))],
    );
    return {
      jobs: jobs.map((job): RecommendedJob => ({ ...job, reason: aiReasons[job.id] ?? rulesReason(job) })),
    };
  }

  /** Reasons for the given jobs that the AI supplied and that pass the checks. Never throws. */
  private async aiReasons(jobs: OpenJob[], categories: string[]): Promise<Record<string, JobReason>> {
    if (!this.ai || !jobs.length) return {};
    let timer: NodeJS.Timeout | undefined;
    try {
      const raw = await Promise.race([
        this.ai.jobReasons({
          jobs: jobs.map((job) => ({
            id: job.id, category: job.category_name, title: job.title,
            price_cents: job.price_cents, currency: job.currency, distance_m: job.distance_m,
          })),
          worker: { categories },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), AI_REASON_TIMEOUT_MS);
        }),
      ]);
      const reasons: Record<string, JobReason> = {};
      for (const { id } of jobs) {
        const text = typeof raw?.[id] === 'string' ? raw[id]!.trim() : '';
        if (text && text.length <= AI_REASON_MAX_CHARS && !/[\r\n\u2028\u2029]/.test(text))
          reasons[id] = { source: 'ai', text };
      }
      return reasons;
    } catch (error) {
      // Message only, never a job or a user: the provider's reply may echo them.
      console.warn('AI job reasons unavailable:', error instanceof Error && error.message === 'timeout' ? 'timeout' : 'error');
      return {};
    } finally {
      clearTimeout(timer);
    }
  }

  async openDetail(userId: string, id: string, point: OpenJobPoint): Promise<OpenJobDetail | null> {
    return this.jobs!.findOpen(userId, id, point);
  }

  async apply(userId: string, id: string, note: string | null) {
    const application = await this.jobs!.apply(userId, id, note);
    if (typeof application === 'string' || 'kind' in application) return application;
    return { application };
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
