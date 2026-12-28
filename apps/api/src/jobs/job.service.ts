import {
  addressInText,
  AI_LIMIT_WINDOW_MS,
  AI_REASON_APPLICANTS,
  AI_REASON_JOBS,
  AI_REASONS_LIMIT,
  REASON_NEAR_M,
  RECOMMENDATIONS_LIMIT,
  type ApplicantReason,
  type ApplicationDraft,
  type Job,
  type JobReason,
  type OpenJob,
  type OpenJobDetail,
  type OpenJobsPage,
  type RecommendedJob,
} from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import { guardedNote, guardedReasons, type AiAdapter } from '../adapters/ai';
import { applicantRulesReason, scoreMatch } from '../matching/score';

import type { AddressInText, DraftFacts, DraftFactsResult, JobApplicantRow, JobChanges, JobRepository, NewJob, OpenJobPoint, OpenJobsQuery } from './job.repository';

// ponytail: the AI reason counters live in process memory, so that ceiling is per container instance.
// Count them with AccountService.waitFor() when the API scales out (#277).
class AiRequestLimit {
  private readonly windows = new Map<string, { used: number; endsAt: number }>();
  private nextSweep = 0;

  constructor(private readonly limit: number) {}

  /** Consumes one request or returns the number of seconds until the window resets. */
  take(userId: string, now: number): number | undefined {
    if (now >= this.nextSweep) {
      for (const [id, window] of this.windows) {
        if (window.endsAt <= now) this.windows.delete(id);
      }
      this.nextSweep = now + AI_LIMIT_WINDOW_MS;
    }

    const window = this.windows.get(userId);
    if (!window || window.endsAt <= now) {
      this.windows.set(userId, { used: 1, endsAt: now + AI_LIMIT_WINDOW_MS });
    } else if (window.used >= this.limit) {
      return Math.ceil((window.endsAt - now) / 1000);
    } else {
      window.used++;
    }
  }
}

type DraftNoteResult = ApplicationDraft | Exclude<DraftFactsResult, DraftFacts>
  | { kind: 'rate_limited'; retryAfterSeconds: number };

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
  private readonly reasonsLimit = new AiRequestLimit(AI_REASONS_LIMIT);

  constructor(
    private readonly jobs?: JobRepository,
    /** Optional: without it, or when it fails, every reason is built from the rules. */
    private readonly ai?: AiAdapter,
    private readonly now: () => number = Date.now,
    /** Counts one draft. Over the limit: the seconds to wait. */
    private readonly draftWait: (userId: string) => Promise<number | undefined> = async () => undefined,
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
  async post(userId: string, input: Omit<NewJob, 'status'>): Promise<Job | AddressInText | 'unknown_category'> {
    const field = addressInText(input);
    if (field) return { kind: 'address_in_text', field };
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
      .map(({ job, match, requirements }) => ({
        job, requirements, score: scoreMatch(match),
        needsCertificate: requirements.some(({ status }) => status !== 'approved'),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => Number(a.needsCertificate) - Number(b.needsCertificate) || b.score - a.score
        || a.job.starts_at.localeCompare(b.job.starts_at) || a.job.id.localeCompare(b.job.id))
      .slice(0, RECOMMENDATIONS_LIMIT)
      .map(({ job, requirements }) => ({ ...job, requirements }));
    const aiReasons = await this.aiReasons(
      userId, jobs.slice(0, AI_REASON_JOBS), [...new Set(candidates.map(({ job }) => job.category_name))],
    );
    return {
      jobs: jobs.map((job): RecommendedJob => ({ ...job, reason: aiReasons[job.id] ?? rulesReason(job) })),
    };
  }

  /** Reasons for the given jobs that the AI supplied and that pass the checks. Never throws. */
  private aiReasons(userId: string, jobs: OpenJob[], categories: string[]): Promise<Record<string, JobReason>> {
    const ai = this.ai;
    if (!ai || !jobs.length || this.reasonsLimit.take(userId, this.now()) !== undefined) return Promise.resolve({});
    return guardedReasons(jobs.map((job) => job.id), () => ai.jobReasons({
      jobs: jobs.map((job) => ({
        id: job.id, category: job.category_name, title: job.title,
        price_cents: job.price_cents, currency: job.currency, distance_m: job.distance_m,
      })),
      worker: { categories },
    }), 'job reasons');
  }

  /**
   * One reason per ranked applicant: AI text for the first AI_REASON_APPLICANTS that pass the
   * checks, otherwise a rules reason. Only pending applicants are sent. The order is already decided and is not touched here.
   */
  async applicantReasons(userId: string, rows: JobApplicantRow[]): Promise<ApplicantReason[]> {
    const ai = this.ai;
    const top = rows.filter((row) => row.status === 'pending').slice(0, AI_REASON_APPLICANTS);
    const aiReasons = ai && top.length > 0 && this.reasonsLimit.take(userId, this.now()) === undefined
      ? await guardedReasons(top.map((row) => row.application_id), () => ai.applicantReasons({
        applicants: top.map(({ application_id, category_name, match }) => ({
          id: application_id,
          category: category_name,
          distance_m: match.distanceKm === null ? null : Math.round(match.distanceKm * 10) * 100,
          rating: match.ratingAvg,
          jobs_completed: match.jobsCompleted,
          cancellations: match.cancellations,
        })),
      }), 'applicant reasons')
      : {};
    return rows.map((row) => aiReasons[row.application_id] ?? applicantRulesReason(row.match));
  }

  async openDetail(userId: string, id: string, point: OpenJobPoint): Promise<OpenJobDetail | null> {
    return this.jobs!.findOpen(userId, id, point);
  }

  async apply(userId: string, id: string, note: string | null) {
    const application = await this.jobs!.apply(userId, id, note);
    if (typeof application === 'string' || 'kind' in application) return application;
    return { application };
  }

  /** Saves nothing but the count for the limit. The AI sees the job's category and title and the worker's own numbers, never a person. */
  async draftNote(userId: string, id: string): Promise<DraftNoteResult> {
    const facts = await this.jobs!.draftFacts(userId, id);
    if (typeof facts === 'string' || 'kind' in facts) return facts;
    const retryAfterSeconds = await this.draftWait(userId);
    if (retryAfterSeconds !== undefined) return { kind: 'rate_limited', retryAfterSeconds };
    const { title, category_name: category, jobs_completed, rating_avg: rating } = facts;
    const ai = this.ai;
    const note = ai && await guardedNote(() => ai.draftNote({ category, title, jobs_completed, rating }));
    if (note) return { note, source: 'ai' };
    const t = messages.browseJobs;
    const template = jobs_completed === 0 ? t.draftTemplateNew : jobs_completed === 1 ? t.draftTemplateOne : t.draftTemplateMany;
    const values: Record<string, string> = { title, category, count: String(jobs_completed) };
    return { note: template.replace(/\{(title|category|count)\}/g, (_, key: string) => values[key]!), source: 'template' };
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
