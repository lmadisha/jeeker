import type { VerificationDecisionRequest, VerificationItem } from '@jeeker/shared';

/** Which queue an id belongs to. Ids are never guessed across kinds. */
export type VerificationKind = VerificationItem['kind'];

export type VerificationOutcome = 'approved' | 'rejected' | 'not_found' | 'already_decided' | 'forbidden';

/** Staff queue of submitted verification documents. The storage path never leaves the repository. */
export interface AdminVerificationRepository {
  /** Pending ID documents and certificates, oldest first, without the actor's own. */
  listPending(actorId: string): Promise<VerificationItem[]>;
  /** The user who submitted the document, or null when there is none. */
  ownerOf(actorId: string, id: string, kind?: VerificationKind): Promise<string | null>;
  /** The private storage path, for signing a short-lived read link. */
  storagePath(actorId: string, id: string, kind?: VerificationKind): Promise<string | null>;
  /**
   * Decide a pending document. Your own document is 'forbidden'. A repeat of your own earlier decision
   * with the same outcome returns that outcome, so a retry on another instance succeeds.
   * Otherwise a decided document is 'already_decided'. The decision, the account update (ID documents only), the audit entry and the owner's notice happen in one transaction.
   * `kind` defaults to 'id_document'.
   */
  decide(actorId: string, id: string, input: VerificationDecisionRequest, kind?: VerificationKind): Promise<VerificationOutcome>;
}
