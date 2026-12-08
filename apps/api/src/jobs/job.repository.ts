import type { Category, Job, JobInput } from '@jeeker/shared';

/** What gets saved: the validated input plus the status the service chose. */
export type NewJob = JobInput & { status: 'open' | 'in_review' };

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
}
