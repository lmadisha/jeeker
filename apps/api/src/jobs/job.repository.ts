import type { Category, Job, JobDetail, JobInput, JobSummary, JobUpdate } from '@jeeker/shared';

/** What gets saved: the validated input plus the status the service chose. */
export type NewJob = JobInput & { status: 'open' | 'in_review' };

export type JobMutation = Job | 'not_found' | 'job_not_open';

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
  listOwn(clientId: string): Promise<JobSummary[]>;
  findOwn(clientId: string, id: string): Promise<{ client_id: string } | null>;
  detail(clientId: string, id: string): Promise<JobDetail | null>;
  updateOwn(clientId: string, id: string, input: JobUpdate): Promise<JobMutation>;
  cancelOwn(clientId: string, id: string): Promise<JobMutation>;
}
