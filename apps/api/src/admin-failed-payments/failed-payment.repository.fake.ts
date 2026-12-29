import { randomUUID } from 'node:crypto';

import { can, type FailedPayment, type FailedPaymentKind, type Permission } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { FailedPaymentRepository, RetryPaymentOutcome } from './failed-payment.repository';

interface FakeFailedPayment {
  payment: FailedPayment;
  partyIds: readonly string[];
  retried?: boolean;
}

export class InMemoryFailedPaymentRepository implements FailedPaymentRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(private readonly users: UserRepository, private readonly records: FakeFailedPayment[] = []) {}

  private async may(actorId: string, permission: Permission, partyIds: readonly string[] = []) {
    const user = await this.users.findById(actorId);
    return !!user && can(user, permission, {}) && !partyIds.includes(actorId);
  }

  async list(actorId: string) {
    if (!await this.may(actorId, 'admin.ledger.view')) return 'forbidden' as const;
    return this.records
      .filter(({ retried, partyIds }) => !retried && !partyIds.includes(actorId))
      .map(({ payment }) => payment)
      .sort((a, b) => a.failedAt.localeCompare(b.failedAt));
  }

  async retry(actorId: string, kind: FailedPaymentKind, id: string): Promise<RetryPaymentOutcome> {
    const record = this.records.find(({ payment }) => payment.kind === kind && payment.id === id);
    if (!await this.may(actorId, 'admin.payments.retry', record?.partyIds)) return 'forbidden';
    if (!record) return 'not_found';
    if (record.retried) return 'not_failed';
    record.retried = true;
    const { amountCents, currency } = record.payment;
    this.audit.push({
      id: randomUUID(), actorId, createdAt: new Date().toISOString(), action: `${kind}.retry`, targetType: kind,
      targetId: id, details: { from: 'failed', to: 'pending', amountCents, currency },
    });
    return 'queued';
  }
}
