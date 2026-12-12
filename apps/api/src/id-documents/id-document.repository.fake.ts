import { randomUUID } from 'node:crypto';

import type { IdDocument } from '@jeeker/shared';

import type { IdDocumentRepository, IdDocumentSubmission } from './id-document.repository';

/** The status the owner sees, plus what the staff queue needs. Tests may seed a plain IdDocument. */
export type StoredIdDocument = IdDocument & { id?: string; path?: string; decidedBy?: string };

const statusOf = ({ status, submittedAt, rejectionReason }: IdDocument): IdDocument => ({ status, submittedAt, rejectionReason });

export class InMemoryIdDocumentRepository implements IdDocumentRepository {
  private readonly submitting = new Set<string>();

  constructor(readonly records = new Map<string, StoredIdDocument>()) {}

  async latest(userId: string) {
    const record = this.records.get(userId);
    return record ? statusOf(record) : null;
  }

  async submit(userId: string, path: string, store: () => Promise<void>): Promise<IdDocumentSubmission> {
    const current = this.records.get(userId);
    if (current?.status === 'approved') return 'already_verified';
    if (current?.status === 'pending' || this.submitting.has(userId)) return 'id_document_pending';
    this.submitting.add(userId);
    try {
      await store();
      const document = { id: randomUUID(), path, status: 'pending', submittedAt: new Date().toISOString(), rejectionReason: null } as const;
      this.records.set(userId, document);
      return statusOf(document);
    } finally {
      this.submitting.delete(userId);
    }
  }
}
