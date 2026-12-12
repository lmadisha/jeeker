import { randomUUID } from 'node:crypto';

import type { VerificationDecisionRequest, VerificationItem } from '@jeeker/shared';

import type { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import type { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { AdminVerificationRepository, VerificationKind, VerificationOutcome } from './verification.repository';

export class InMemoryAdminVerificationRepository implements AdminVerificationRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly documents: InMemoryIdDocumentRepository,
    private readonly users: InMemoryUserRepository,
    private readonly notifications: InMemoryNotificationRepository,
    private readonly certificates?: InMemoryCertificateRepository,
  ) {}

  private find(id: string) {
    return [...this.documents.records].find(([, record]) => record.id === id);
  }

  private lookup(id: string, kind: VerificationKind) {
    if (kind === 'id_document') {
      const found = this.find(id);
      return found && { userId: found[0], record: found[1] };
    }
    const record = [...(this.certificates?.certificates.values() ?? [])].find((row) => row.id === id);
    return record && { userId: record.workerId!, record };
  }

  async listPending(actorId: string) {
    const pending = [...this.documents.records]
      .filter(([userId, record]) => record.status === 'pending' && userId !== actorId)
      .sort(([, a], [, b]) => a.submittedAt.localeCompare(b.submittedAt));
    const documents = await Promise.all(pending.map(async ([userId, record]): Promise<VerificationItem> => ({
      id: record.id!, kind: 'id_document', userId,
      firstName: (await this.users.findById(userId))?.firstName ?? null, submittedAt: record.submittedAt,
    })));
    const waiting = [...(this.certificates?.certificates.values() ?? [])]
      .filter((record) => record.status === 'pending' && record.workerId !== actorId);
    const certificates = await Promise.all(waiting.map(async (record): Promise<VerificationItem> => ({
      id: record.id!, kind: 'certificate', userId: record.workerId!,
      firstName: (await this.users.findById(record.workerId!))?.firstName ?? null, submittedAt: record.submittedAt,
      ...(await this.certificates!.describe(record.workerId!, record.requirementId!)),
    })));
    return [...documents, ...certificates].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id));
  }

  async ownerOf(_actorId: string, id: string, kind: VerificationKind = 'id_document') {
    return this.lookup(id, kind)?.userId ?? null;
  }

  async storagePath(_actorId: string, id: string, kind: VerificationKind = 'id_document') {
    return this.lookup(id, kind)?.record.path ?? null;
  }

  async decide(actorId: string, id: string, input: VerificationDecisionRequest, kind: VerificationKind = 'id_document'): Promise<VerificationOutcome> {
    const certificate = kind === 'certificate';
    const found = this.lookup(id, kind);
    if (!found) return 'not_found';
    const { userId, record } = found;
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
    if (approved && user && !certificate) user.idVerified = true;
    this.audit.push({
      id: randomUUID(), createdAt: new Date().toISOString(),
      actorId, action: `${kind}.${input.decision}`, targetType: kind, targetId: id,
      details: input.decision === 'reject' ? { reason: input.reason } : {},
    });
    await this.notifications.add({
      userId, kind: `${kind}_${approved ? 'approved' : 'rejected'}` as const, path: certificate ? '/certificates' : '/verify-id',
      params: certificate ? { certificateId: id } : {},
    });
    return record.status;
  }
}
