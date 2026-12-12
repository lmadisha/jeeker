import type { VerificationDecisionRequest, VerificationItem } from '@jeeker/shared';

export type VerificationOutcome = 'approved' | 'rejected' | 'not_found' | 'already_decided' | 'forbidden';

/** Staff queue of submitted verification documents. The storage path never leaves the repository. */
export interface AdminVerificationRepository {
  /** Pending items, oldest first, without the actor's own documents. */
  listPending(actorId: string): Promise<VerificationItem[]>;
  /** The user who submitted the document, or null when there is none. */
  ownerOf(actorId: string, id: string): Promise<string | null>;
  /** The private storage path, for signing a short-lived read link. */
  storagePath(actorId: string, id: string): Promise<string | null>;
  /**
   * Decide a pending document. Your own document is 'forbidden'. A repeat of your own earlier decision
   * with the same outcome returns that outcome, so a retry on another instance succeeds.
   * Otherwise a decided document is 'already_decided'. The decision, the account update and the audit entry happen in one transaction.
   */
  decide(actorId: string, id: string, input: VerificationDecisionRequest): Promise<VerificationOutcome>;
}
