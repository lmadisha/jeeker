import type { IdDocument } from '@jeeker/shared';

export type IdDocumentSubmission = IdDocument | 'already_verified' | 'id_document_pending';

export interface IdDocumentRepository {
  latest(userId: string): Promise<IdDocument | null>;
  /** Reserve the pending row before storing the object. A failed write releases the reservation. */
  submit(userId: string, path: string, store: () => Promise<void>): Promise<IdDocumentSubmission>;
}
