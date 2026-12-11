import type { InMemoryBookingRepository } from '../bookings/booking.repository.fake';
import type { InMemoryLedgerRepository } from '../ledger/ledger.repository.fake';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import {
  decideCancellation,
  type CancelInput,
  type CancelOutcome,
  type CancellationRepository,
} from './cancellation.repository';

/**
 * In-memory cancellation for route tests. It settles the fake booking, appends the ledger rows and
 * records what the Postgres repository queues, so tests can check the three amounts add up.
 */
export class InMemoryCancellationRepository implements CancellationRepository {
  readonly refunds: { bookingId: string; amountCents: number; currency: string; requestedBy: string; idempotencyKey: string }[] = [];
  readonly payouts: { bookingId: string; amountCents: number; currency: string; idempotencyKey: string }[] = [];
  /** What the job, the application and the worker's profile did. */
  readonly effects: { bookingId: string; job: 'open' | 'cancelled'; withdrawn: boolean; cancellationCounted: boolean }[] = [];

  constructor(
    private readonly bookings: InMemoryBookingRepository,
    private readonly ledger: InMemoryLedgerRepository,
    private readonly notifications?: Pick<InMemoryNotificationRepository, 'add'>,
  ) {}

  async cancel({ bookingId, userId, refundCents, now }: CancelInput): Promise<CancelOutcome> {
    const stored = this.bookings.bookings.get(bookingId);
    const record = await this.bookings.findCancellation(userId, bookingId);
    if (!stored || !record) return 'not_cancellable';
    const decision = decideCancellation(record, userId, now, refundCents);
    if (typeof decision === 'string' || 'quote' in decision) return decision;

    const { settle, by, late } = decision;
    const { currency } = record;
    const key = (type: string) => `${type}:${bookingId}`;
    const rows = [
      { type: 'refund', cents: settle.refund_cents },
      { type: 'release', cents: settle.worker_cents },
      { type: 'fee', cents: settle.platform_cents },
    ] as const;
    for (const { type, cents } of rows) {
      if (cents > 0 && await this.ledger.append(
        { bookingId, type, amountCents: cents, currency, providerEventId: key(type) },
      ) !== 'written') throw new Error('Cancellation ledger conflict');
    }
    stored.booking.status = 'refunded';
    this.refunds.push({
      bookingId, amountCents: settle.refund_cents, currency, requestedBy: userId, idempotencyKey: key('refund'),
    });
    if (settle.worker_cents > 0) {
      this.payouts.push({ bookingId, amountCents: settle.worker_cents, currency, idempotencyKey: key('payout') });
    }
    this.effects.push({
      bookingId, job: by === 'worker' ? 'open' : 'cancelled', withdrawn: by === 'worker',
      cancellationCounted: by === 'worker' && late,
    });

    const jobTitle = (await this.bookings.find(userId, bookingId))?.booking.job.title ?? undefined;
    await this.notifications?.add({
      userId: by === 'client' ? record.workerId : record.clientId,
      kind: 'cancellation', path: `/bookings/${bookingId}`, params: { job_title: jobTitle },
    });
    return {
      cancellation: {
        refund_cents: settle.refund_cents, worker_cents: settle.worker_cents,
        platform_cents: settle.platform_cents, currency, cancelled_by: by,
      },
    };
  }
}
