import type { BookingStatus, LedgerEntryType } from '@jeeker/shared';

import type { EarningsRepository, EarningsSource } from './earnings.repository';

export interface FakeEarningsBooking extends Omit<EarningsSource, 'sums' | 'bookingFeeCents' | 'currency' | 'payoutStatus'> {
  workerId: string;
  payoutStatus?: EarningsSource['payoutStatus'];
  bookingStatus: BookingStatus;
  bookingFeeCents?: number;
  /** The booking's ledger rows. Summed per type, like the SQL does. */
  entries: { type: LedgerEntryType; amountCents: number }[];
}

export class InMemoryEarningsRepository implements EarningsRepository {
  constructor(private readonly bookings: FakeEarningsBooking[] = []) {}

  async forWorker(workerId: string): Promise<EarningsSource[]> {
    return this.bookings
      .filter((booking) => booking.workerId === workerId && booking.entries.length > 0)
      .map(({ entries, bookingFeeCents = 0, payoutStatus = null, ...booking }) => {
        const sums = { hold: 0, release: 0, fee: 0, refund: 0 };
        for (const { type, amountCents } of entries) sums[type] += amountCents;
        return { bookingId: booking.bookingId, jobTitle: booking.jobTitle, clientFirstName: booking.clientFirstName,
          bookingStatus: booking.bookingStatus, updatedAt: booking.updatedAt, bookingFeeCents, currency: 'ZAR', sums, payoutStatus };
      });
  }
}
