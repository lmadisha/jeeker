import type { IdDocument } from '@jeeker/shared';

import type { IdDocumentRepository, IdDocumentSubmission } from './id-document.repository';

export class InMemoryIdDocumentRepository implements IdDocumentRepository {
  private readonly submitting = new Set<string>();

  constructor(private readonly documents = new Map<string, IdDocument>()) {}

  async latest(userId: string) {
    return this.documents.get(userId) ?? null;
  }

  async submit(userId: string, _path: string, store: () => Promise<void>): Promise<IdDocumentSubmission> {
    const current = this.documents.get(userId);
    if (current?.status === 'approved') return 'already_verified';
    if (current?.status === 'pending' || this.submitting.has(userId)) return 'id_document_pending';
    this.submitting.add(userId);
    try {
      await store();
      const document = { status: 'pending', submittedAt: new Date().toISOString(), rejectionReason: null } as const;
      this.documents.set(userId, document);
      return document;
    } finally {
      this.submitting.delete(userId);
    }
  }
}
