import type { JobApplicant, JobDetail } from './jobs';

// Matches the booking_status enum in the database.
export type BookingStatus =
  | 'awaiting_payment'
  | 'funded'
  | 'marked_done'
  | 'completed'
  | 'disputed'
  | 'refunded'
  | 'cancelled';

export interface Booking {
  id: string;
  job_id: string;
  status: BookingStatus;
  price_cents: number;
  fee_cents: number;
  total_cents: number;
  currency: JobDetail['currency'];
  expires_at: string | null;
  funded_at: string | null;
}

/** The 201 body of POST /v1/applications/{id}/hire. */
export interface HireApplicationResponse {
  booking: Booking & { status: 'awaiting_payment'; expires_at: null; funded_at: null };
  checkout_url: string;
}

export type HirePreview = Pick<JobDetail, 'price_cents' | 'currency'> &
  Pick<JobApplicant, 'worker'>;

export function paymentWaitState(status: BookingStatus, timedOut: boolean) {
  if (status === 'cancelled' || status === 'refunded') return 'closed';
  if (status === 'awaiting_payment') return timedOut ? 'timed_out' : 'waiting';
  return 'confirmed';
}
