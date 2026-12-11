import {
  CANCELLATION,
  cancellationQuote,
  type BookingCancelResponse,
  type BookingCancellationQuoteResponse,
  type CancellationQuote,
} from '@jeeker/shared';

import type { CancellationRecord } from '../bookings/booking.repository';

export type CancelOutcome =
  | { cancellation: BookingCancelResponse['cancellation'] }
  /** The amounts the user saw are out of date. The caller shows these and asks again. */
  | { quote: BookingCancellationQuoteResponse['quote'] }
  | 'not_cancellable';

export interface CancelInput {
  bookingId: string;
  /** A party to the booking. The caller has already checked this. */
  userId: string;
  /** The refund the user was shown. */
  refundCents: number;
  /** Unix milliseconds. The one clock for the quote and the start check. */
  now: number;
}

/**
 * Applies the cancellation policy to a funded booking in one transaction: the ledger rows, the
 * booking status, the refund and payout queues, the job, and the notice to the other party.
 * Sending the money to the provider happens after commit (RefundDispatcher, PayoutDispatcher).
 */
export interface CancellationRepository {
  cancel(input: CancelInput): Promise<CancelOutcome>;
}

export type Decision =
  | 'not_cancellable'
  | { quote: BookingCancellationQuoteResponse['quote'] }
  | { settle: CancellationQuote; by: 'client' | 'worker'; late: boolean };

/** The one rule both repositories apply to the booking row they have locked. */
export function decideCancellation(
  record: CancellationRecord, userId: string, now: number, refundCents: number,
): Decision {
  const { status, startsAt, fundedAt, priceCents, feeCents, currency } = record;
  if (status !== 'funded' || fundedAt === null || now >= startsAt) return 'not_cancellable';
  const by = userId === record.clientId ? 'client' : 'worker';
  const quote = cancellationQuote({ by, now, startsAt, fundedAt, priceCents, feeCents });
  if (quote.refund_cents !== refundCents) {
    return { quote: { ...quote, currency, quoted_at: new Date(now).toISOString() } };
  }
  return { settle: quote, by, late: startsAt - now < CANCELLATION.fullRefundHours * 3_600_000 };
}
