import type { JobDetail } from './jobs';

export type EarningsStatus = 'held' | 'paid' | 'refunded' | 'disputed';

export interface EarningsBooking {
  booking_id: string;
  job_title: string | null;
  client_first_name: string | null;
  status: EarningsStatus;
  paid_cents: number;
  held_cents: number;
  updated_at: string;
}

/** The 200 body of GET /v1/me/earnings. Every number comes from the worker's ledger rows. */
export interface EarningsResponse {
  currency: JobDetail['currency'];
  paid_cents: number;
  held_cents: number;
  bookings: EarningsBooking[];
}
