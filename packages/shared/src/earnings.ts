import type { JobDetail } from './jobs';

/** paid: the payout was sent. on_its_way: released, the payout is waiting or not known. */
export type EarningsStatus = 'held' | 'on_its_way' | 'payout_failed' | 'paid' | 'refunded' | 'disputed';

export interface EarningsBooking {
  booking_id: string;
  job_title: string | null;
  client_first_name: string | null;
  status: EarningsStatus;
  paid_cents: number;
  /** Released, but not sent: a failed payout counts here too. */
  on_its_way_cents: number;
  held_cents: number;
  updated_at: string;
}

/** The 200 body of GET /v1/me/earnings. Amounts come from the worker's ledger rows, the payout says what was sent. */
export interface EarningsResponse {
  currency: JobDetail['currency'];
  paid_cents: number;
  on_its_way_cents: number;
  held_cents: number;
  bookings: EarningsBooking[];
}
