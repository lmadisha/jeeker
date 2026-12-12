import { randomUUID } from 'node:crypto';

import { can, disputeAmounts, type DisputeResolution, type DisputeResolutionRequest } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { FakeAuditRow, FakeMoneyRow } from '../admin-audit/audit.repository.fake';
import type { AdminDisputeRepository, ResolveDisputeOutcome, StoredDisputeDetail } from './dispute.repository';

interface FakeDispute {
  detail: StoredDisputeDetail;
  partyIds: readonly string[];
  decidedBy?: string;
}

export class InMemoryAdminDisputeRepository implements AdminDisputeRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(private readonly users: UserRepository, private readonly records: FakeDispute[] = []) {}

  countOpen() {
    return this.records.filter(({ detail }) => detail.resolution === null).length;
  }

  money(): FakeMoneyRow[] {
    return this.records.flatMap(({ detail }) => detail.ledger.map((row) => ({ ...row, bookingId: detail.booking.id })));
  }

  private async mayReview(actorId: string, partyIds?: readonly string[]) {
    const user = await this.users.findById(actorId);
    return user && can(user, 'admin.disputes.resolve', { partyIds });
  }

  async list(actorId: string) {
    if (!await this.mayReview(actorId)) return 'forbidden' as const;
    return this.records
      .filter(({ detail, partyIds }) => !detail.resolution && !partyIds.includes(actorId))
      .map(({ detail }) => ({ id: detail.id, title: detail.booking.title, createdAt: detail.createdAt }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async detail(actorId: string, id: string) {
    const record = this.records.find(({ detail }) => detail.id === id);
    if (!await this.mayReview(actorId, record?.partyIds)) return 'forbidden' as const;
    return record?.detail ?? 'not_found';
  }

  async resolve(actorId: string, id: string, input: DisputeResolutionRequest): Promise<ResolveDisputeOutcome> {
    const record = this.records.find(({ detail }) => detail.id === id);
    if (!await this.mayReview(actorId, record?.partyIds)) return 'forbidden';
    if (!record) return 'not_found';
    const { booking, resolution: previous } = record.detail;
    if (previous) {
      if (record.decidedBy !== actorId || previous.decision !== input.decision ||
        (input.decision === 'split' && input.workerCents !== previous.workerPayoutCents)) return 'already_resolved';
      return { bookingId: booking.id, resolution: previous, replayed: true };
    }

    const amounts = disputeAmounts(input, booking.priceCents, booking.feeCents);
    if (!amounts) return 'bad_amount';
    if (booking.status !== 'disputed') return 'invalid_state';
    const resolution: DisputeResolution = {
      id, ...amounts, decision: input.decision, status: 'resolved', currency: booking.currency,
      bookingStatus: input.decision === 'release' ? 'completed' : 'refunded',
    };
    const createdAt = new Date().toISOString();
    for (const [type, amountCents] of [
      ['refund', amounts.clientRefundCents], ['release', amounts.workerPayoutCents], ['fee', amounts.platformFeeCents],
    ] as const) {
      if (amountCents > 0) record.detail.ledger.push({ id: randomUUID(), type, amountCents, currency: booking.currency, createdAt });
    }
    record.detail.resolution = resolution;
    booking.status = resolution.bookingStatus;
    record.decidedBy = actorId;
    this.audit.push({
      id: randomUUID(), actorId, createdAt, action: 'dispute.resolve', targetType: 'dispute', targetId: id,
      details: { decision: input.decision, currency: booking.currency, ...amounts },
    });
    return { bookingId: booking.id, resolution, replayed: false };
  }
}
