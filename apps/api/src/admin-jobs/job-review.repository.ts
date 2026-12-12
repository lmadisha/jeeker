import type { JobDecisionRequest, JobReviewItem } from '@jeeker/shared';

export type JobDecisionOutcome = 'open' | 'cancelled' | 'not_found' | 'already_decided' | 'job_expired' | 'forbidden';

/** Staff queue of jobs held for review. The full address never leaves the repository. */
export interface AdminJobRepository {
  /** Held jobs, oldest first, without the actor's own posts. */
  listInReview(actorId: string): Promise<JobReviewItem[]>;
  /** The client who posted the job, or null when there is none. */
  ownerOf(actorId: string, id: string): Promise<string | null>;
  /**
   * Release (status open) or remove (status cancelled) a held job. Your own job is 'forbidden'.
   * A repeat of your own earlier decision with the same outcome returns that outcome, so a retry on
   * another instance succeeds. Otherwise a job that is not held is 'already_decided'. Releasing a held job
   * whose start time has passed is 'job_expired'; removing it is still allowed.
   * The status change, the audit entry and the client's notice happen in one transaction.
   */
  decide(actorId: string, id: string, input: JobDecisionRequest): Promise<JobDecisionOutcome>;
}
