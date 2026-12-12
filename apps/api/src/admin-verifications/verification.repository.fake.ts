import type { VerificationDecisionRequest } from '@jeeker/shared';

import type { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import type { AdminVerificationRepository, VerificationOutcome } from './verification.repository';

export class InMemoryAdminVerificationRepository implements AdminVerificationRepository {
  readonly audit: { actorId: string; action: string; targetType: string; targetId: string; details: object }[] = [];

  constructor(
    private readonly documents: InMemoryIdDocumentRepository,
    private readonly users: InMemoryUserRepository,
    private readonly notifications: InMemoryNotificationRepository,
  ) {}

  private find(id: string) {
    return [...this.documents.records].find(([, record]) => record.id === id);
  }

  async listPending(actorId: string) {
    const pending = [...this.documents.records]
      .filter(([userId, record]) => record.status === 'pending' && userId !== actorId)
      .sort(([, a], [, b]) => a.submittedAt.localeCompare(b.submittedAt));
    return Promise.all(pending.map(async ([userId, record]) => ({
      id: record.id!, kind: 'id_document' as const, userId,
      firstName: (await this.users.findById(userId))?.firstName ?? null, submittedAt: record.submittedAt,
    })));
  }

  async ownerOf(_actorId: string, id: string) {
    return this.find(id)?.[0] ?? null;
  }

  async storagePath(_actorId: string, id: string) {
    return this.find(id)?.[1].path ?? null;
  }

  async decide(actorId: string, id: string, input: VerificationDecisionRequest): Promise<VerificationOutcome> {
    const found = this.find(id);
    if (!found) return 'not_found';
    const [userId, record] = found;
    if (userId === actorId) return 'forbidden';
    const approved = input.decision === 'approve';
    if (record.status !== 'pending') {
      return record.decidedBy === actorId && record.status === (approved ? 'approved' : 'rejected')
        ? record.status : 'already_decided';
    }
    record.status = approved ? 'approved' : 'rejected';
    record.rejectionReason = input.decision === 'reject' ? input.reason : null;
    record.decidedBy = actorId;
    const user = await this.users.findById(userId);
    if (approved && user) user.idVerified = true;
    this.audit.push({
      actorId, action: `id_document.${input.decision}`, targetType: 'id_document', targetId: id,
      details: input.decision === 'reject' ? { reason: input.reason } : {},
    });
    await this.notifications.add({
      userId, kind: approved ? 'id_document_approved' : 'id_document_rejected', path: '/verify-id', params: {},
    });
    return record.status;
  }
}
