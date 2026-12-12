import type { ReportDecisionRequest, ReportQueueItem } from '@jeeker/shared';

export type ReportDecisionOutcome = 'actioned' | 'dismissed' | 'not_found' | 'already_decided' | 'forbidden' | 'invalid';

/** Staff queue of open reports (A-06). Only first names and the reported job's title leave the repository. */
export interface AdminReportRepository {
  /** Open reports, oldest first, without those the actor filed or that involve the actor. */
  listOpen(actorId: string): Promise<ReportQueueItem[]>;
  /**
   * Action or dismiss an open report. A report the actor filed, or about the actor or the actor's job, is
   * 'forbidden'. A repeat of the actor's own earlier decision with the same outcome returns that outcome,
   * so a retry on another instance succeeds. Any other decided report is 'already_decided'.
   * The status change and the audit entry happen in one transaction. Nobody is suspended or notified.
   */
  decide(actorId: string, id: string, input: ReportDecisionRequest): Promise<ReportDecisionOutcome>;
}
