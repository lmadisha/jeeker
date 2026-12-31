import type { Category, Job, JobApplicant, JobApplication, JobDetail, JobInput, JobRequirement, JobSummary, JobUpdate, MyApplication, OpenJob, OpenJobDetail, OpenJobsFilters, PublicJobField } from '@jeeker/shared';
import type { MatchInput } from '../matching/score';

/** What gets saved: the validated input plus the status the service chose. */
export type NewJob = Omit<JobInput, 'area'> & { area?: string | null } & { status: 'open' | 'in_review' };

export type JobChanges = Omit<JobUpdate, 'area'> & { area?: string | null };

/** A field open to everyone repeats the job's private address, so nothing was saved. */
export type AddressInText = { kind: 'address_in_text'; field: PublicJobField };

export type JobMutation = Job | AddressInText | { kind: 'limit_too_low' } | 'not_found' | 'job_not_open';

export type ApplyResult = JobApplication | 'not_found' | 'job_not_open' | 'applications_closed'
  | 'already_applied' | 'offering_missing' | 'blocked' | 'email_unverified' | 'phone_required'
  /** The names of the active requirements the worker has no approved certificate for, read in the same transaction. */
  | { kind: 'requirement_missing'; names: string[] };

/** What drafting a note may read: the job's title and category and the worker's own numbers there. */
export interface DraftFacts {
  title: string;
  category_name: string;
  jobs_completed: number;
  rating_avg: number | null;
}

export type DraftFactsResult = DraftFacts | Exclude<ApplyResult, JobApplication | 'email_unverified' | 'phone_required'>;

/** What the in-memory job repository asks of the certificates fake. Postgres reads the tables directly. */
export interface RequirementSource {
  requirementsFor(workerId: string, categoryId: string): Promise<JobRequirement[]>;
}

export type WithdrawResult = JobApplication | 'not_found' | 'already_hired' | 'not_pending' | 'booking_pending';

export type ApplicationReviewError = 'not_found' | 'application_not_pending';
export type ShortlistResult = { id: string; shortlisted: boolean } | ApplicationReviewError | 'blocked';
export type RejectResult = { id: string; status: 'rejected' } | ApplicationReviewError;
export type ApplicationReviewResult = ShortlistResult | RejectResult;

export type JobApplicantRow = Omit<JobApplicant, 'worker' | 'reason'> & {
  worker: Omit<JobApplicant['worker'], 'photo_url'> & { photo_path: string | null };
  /** What scoring needs. The route ranks with it and never returns it. */
  match: MatchInput;
  /** The job's category name, for the AI reason. Never returned. */
  category_name: string;
};

export type JobRecommendationCandidate = { job: OpenJob; match: MatchInput; requirements: JobRequirement[] };

export type OpenJobCursor = Pick<OpenJob, 'urgent' | 'distance_m' | 'id'>;

export type OpenJobPoint = JobInput['location'] & { now: number };

export interface OpenJobsQuery extends OpenJobPoint, OpenJobsFilters {
  q: string;
  cursor: OpenJobCursor | null;
  limit: number;
}

/**
 * The Postgres version (job.repository.postgres.ts) runs each call as the signed-in user, so
 * the row-level security policies on jobs apply. Callers pass only the authenticated user's own
 * id. Never log a job: the address and description are personal data.
 */
export interface JobRepository {
  /** Active categories, by name. */
  listCategories(userId: string): Promise<Category[]>;
  /** The category when it exists and is active, else null. */
  findCategory(userId: string, id: string): Promise<Category | null>;
  /** Saves a job for `clientId` and returns it. */
  create(clientId: string, job: NewJob): Promise<Job>;
  /** Distances are whole km from the public point, and sorted on that, so the cursor cannot leak the exact place. */
  listOpen(userId: string, query: OpenJobsQuery): Promise<OpenJob[]>;
  listRecommendationCandidates(userId: string, now: number): Promise<JobRecommendationCandidate[]>;
  findOpen(userId: string, id: string, point: OpenJobPoint): Promise<OpenJobDetail | null>;
  apply(userId: string, jobId: string, note: string | null): Promise<ApplyResult>;
  /** The same eligibility checks as `apply`, up to the worker's offering, and writes nothing. */
  draftFacts(userId: string, jobId: string): Promise<DraftFactsResult>;
  listApplications(workerId: string): Promise<MyApplication[]>;
  findWorkerApplicationOwner(workerId: string, id: string): Promise<{ worker_id: string } | null>;
  withdrawApplication(workerId: string, id: string): Promise<WithdrawResult>;
  listOwn(clientId: string): Promise<JobSummary[]>;
  findOwn(clientId: string, id: string): Promise<{ client_id: string } | null>;
  detail(clientId: string, id: string): Promise<JobDetail | null>;
  applicants(clientId: string, jobId: string): Promise<JobApplicantRow[]>;
  findApplicationOwner(clientId: string, id: string): Promise<{ client_id: string } | null>;
  setShortlisted(clientId: string, id: string, shortlisted: boolean): Promise<ShortlistResult>;
  rejectApplication(clientId: string, id: string): Promise<RejectResult>;
  updateOwn(clientId: string, id: string, input: JobChanges): Promise<JobMutation>;
  cancelOwn(clientId: string, id: string): Promise<JobMutation>;
}
