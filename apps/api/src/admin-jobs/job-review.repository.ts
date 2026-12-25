import type { JobDecisionRequest, JobReviewDetail, JobReviewItem } from '@jeeker/shared';

export type JobDecisionOutcome = 'open' | 'cancelled' | 'not_found' | 'already_decided' | 'job_not_open' | 'job_expired' | 'forbidden';

/** Staff job review. The full address never leaves the repository. */
export interface AdminJobRepository {
  /** Held jobs, oldest first, without the actor's own posts. */
  listInReview(actorId: string): Promise<JobReviewItem[]>;
  /** A job in any status. */
  find(actorId: string, id: string): Promise<JobReviewDetail | null>;
  /** The client who posted the job, or null when there is none. */
  ownerOf(actorId: string, id: string): Promise<string | null>;
  /**
   * Release or remove a held job, or remove an open job without a live booking with expectedStatus.
   * Your own job is 'forbidden'. A repeat of your own decision with the same outcome returns that
   * outcome. Other status conflicts return 'already_decided' for held-job decisions and 'job_not_open'
   * for open-job removals. Releasing a held job after its start returns 'job_expired'.
   * The status change, the audit entry and the client's notice happen in one transaction.
   */
  decide(actorId: string, id: string, input: JobDecisionRequest): Promise<JobDecisionOutcome>;
}
