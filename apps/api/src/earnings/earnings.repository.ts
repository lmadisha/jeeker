import type { Booking, BookingStatus, LedgerEntryType } from '@jeeker/shared';

/** One booking's ledger rows, summed per type, as the database or the fake hands them over. */
export interface EarningsSource {
  bookingId: string;
  jobTitle: string | null;
  clientFirstName: string | null;
  bookingStatus: BookingStatus;
  /** The booking's own fee. Used only while no fee row exists yet. */
  bookingFeeCents: number;
  currency: string;
  sums: Record<LedgerEntryType, number>;
  /** null when nothing is released or no payout is known. */
  payoutStatus: NonNullable<Booking['payout_status']> | null;
  updatedAt: string;
}

export interface EarningsRepository {
  /** The worker's bookings that have at least one ledger row. Read as that worker, under RLS. */
  forWorker(workerId: string): Promise<EarningsSource[]>;
}
