import { JOB_CURRENCY, type EarningsBooking, type EarningsResponse, type EarningsStatus } from '@jeeker/shared';

import type { EarningsSource } from './earnings.repository';

function statusOf({ bookingStatus, payoutStatus, sums: { release } }: EarningsSource): EarningsStatus {
  // Released money goes by its payout, also after a late cancellation or dispute split. Never "paid" unless sent.
  if (release > 0) {
    if (payoutStatus === 'sent') return 'paid';
    return payoutStatus === 'failed' ? 'payout_failed' : 'on_its_way';
  }
  if (bookingStatus === 'disputed') return 'disputed';
  if (bookingStatus === 'refunded' || bookingStatus === 'cancelled') return 'refunded';
  return 'held';
}

/**
 * paid = released and sent to the worker. on its way = released and not sent, a failed payout too.
 * held = what is still in the hold after releases, fees and refunds, less the client's fee when no fee
 * row has been written yet, so the worker sees only their own share.
 */
export function toEarnings(sources: EarningsSource[]): EarningsResponse {
  const bookings: EarningsBooking[] = sources.flatMap((source): EarningsBooking[] => {
    // One currency exists today. Another is left out of the totals, never summed into rands.
    if (source.currency !== JOB_CURRENCY) {
      console.warn('Earnings skipped a booking in an unsupported currency');
      return [];
    }
    const { hold, release, fee, refund } = source.sums;
    const left = hold - release - fee - refund;
    const held = left > 0 ? Math.max(0, left - (fee === 0 ? source.bookingFeeCents : 0)) : 0;
    const status = statusOf(source);
    return [{
      booking_id: source.bookingId,
      job_title: source.jobTitle,
      client_first_name: source.clientFirstName,
      status,
      paid_cents: status === 'paid' ? release : 0,
      on_its_way_cents: status === 'paid' ? 0 : release,
      held_cents: held,
      updated_at: source.updatedAt,
    }];
  });
  bookings.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.booking_id.localeCompare(b.booking_id));
  return {
    currency: JOB_CURRENCY,
    paid_cents: bookings.reduce((sum, row) => sum + row.paid_cents, 0),
    on_its_way_cents: bookings.reduce((sum, row) => sum + row.on_its_way_cents, 0),
    held_cents: bookings.reduce((sum, row) => sum + row.held_cents, 0),
    bookings,
  };
}
