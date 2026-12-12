import type { JobApplicant, JobDetail } from './jobs';
import type { CancellationQuote } from './cancellation';

// Matches the booking_status enum in the database.
export type BookingStatus =
  | 'awaiting_payment'
  | 'funded'
  | 'marked_done'
  | 'completed'
  | 'disputed'
  | 'refunded'
  | 'cancelled';

export type BookingRole = 'client' | 'worker';

type BookingReadAmounts =
  | { role: 'client'; fee_cents: number; total_cents: number }
  | { role: 'worker'; fee_cents?: never; total_cents?: never };

interface BookingListFields {
  id: string;
  status: BookingStatus;
  price_cents: number;
  currency: JobDetail['currency'];
  job: { title: string | null; starts_at: string };
  other_party: { first_name: string | null };
}

export type BookingListItem = BookingListFields & BookingReadAmounts;

export interface BookingProofPhoto {
  id: string;
  url: string;
}

export interface BookingDisputeSummary {
  reason: string;
  raised_by: string;
  created_at: string;
  status: 'open' | 'resolved';
}

export interface BookingDispute extends BookingDisputeSummary {
  id: string;
  booking_id: string;
  photos: string[];
}

export interface RaiseDisputeResponse {
  dispute: BookingDispute;
}

export function isBookingDisputable(status: BookingStatus) {
  return status === 'funded' || status === 'marked_done';
}

export interface BookingContact {
  first_name: string | null;
  phone: string;
}

export interface BookingReview {
  id: string;
  stars: number;
  comment: string | null;
  visible: boolean;
  created_at: string;
}

export interface BookingReviewInput {
  stars: number;
  comment?: string;
}

export type Booking = BookingListItem & {
  job_id: string;
  original_starts_at?: string;
  application_id?: string;
  expires_at: string | null;
  funded_at: string | null;
  marked_done_at: string | null;
  auto_release_at: string | null;
  proof_photos: BookingProofPhoto[];
  dispute: BookingDisputeSummary | null;
  review: { mine: BookingReview | null; theirs: BookingReview | null; window_ends_at: string | null };
  payout_status?: 'pending' | 'sent' | 'failed';
  job: BookingListItem['job'] & { area: JobDetail['area']; address: string | null };
  other_party: BookingListItem['other_party'] & { id: string };
  contact: BookingContact | null;
};

export interface BookingDetailResponse {
  booking: Booking;
}

export interface BookingCancellationQuoteResponse {
  quote: CancellationQuote & { currency: Booking['currency']; quoted_at: string };
}

export interface BookingCancelResponse {
  booking: Booking;
  cancellation: {
    refund_cents: number;
    worker_cents: number;
    platform_cents: number;
    currency: Booking['currency'];
    cancelled_by: 'client' | 'worker';
  };
}

export interface BookingListResponse {
  bookings: BookingListItem[];
}

/** The 200 body of POST /v1/bookings/{id}/checkout. */
export interface BookingCheckoutResponse {
  checkout_url: string;
}

/** Where the payment provider sends the buyer afterwards. The API maps it to a fixed URL. */
export type CheckoutReturnTo = 'app' | 'web';

/** The 201 body of POST /v1/applications/{id}/hire. */
export interface HireApplicationResponse extends BookingCheckoutResponse {
  booking: Omit<Booking, 'role' | 'job' | 'other_party' | 'fee_cents' | 'total_cents' | 'marked_done_at' | 'auto_release_at' | 'proof_photos' | 'dispute' | 'contact' | 'review'> & {
    fee_cents: number;
    total_cents: number;
    status: 'awaiting_payment'; expires_at: string; funded_at: null;
  };
}

export type BookingGroup = 'upcoming' | 'to_confirm' | 'completed' | 'disputed';

export function bookingGroup(status: BookingStatus, role: BookingRole): BookingGroup | null {
  switch (status) {
    case 'awaiting_payment': return role === 'client' ? 'upcoming' : null;
    case 'funded': return 'upcoming';
    case 'marked_done': return 'to_confirm';
    case 'completed':
    case 'cancelled':
    case 'refunded': return 'completed';
    case 'disputed': return 'disputed';
  }
}

export type HirePreview = Pick<JobDetail, 'price_cents' | 'currency'> &
  Pick<JobApplicant, 'worker'>;

export function paymentWindowClosed(booking: Pick<Booking, 'status' | 'expires_at' | 'funded_at'>, now: number) {
  return (booking.status === 'awaiting_payment' || booking.status === 'cancelled')
    && booking.funded_at === null && booking.expires_at !== null && Date.parse(booking.expires_at) <= now;
}

export function bookingReviewState(booking: Pick<Booking, 'status' | 'review'>, now: number) {
  if (booking.status !== 'completed' || !booking.review) return 'unavailable';
  if (booking.review.mine?.visible) return 'published';
  const deadline = booking.review.window_ends_at;
  if (deadline === null || Date.parse(deadline) <= now) return 'closed';
  return booking.review.mine ? 'pending' : 'open';
}

export function paymentWaitState(status: BookingStatus, timedOut: boolean) {
  if (status === 'cancelled' || status === 'refunded') return 'closed';
  if (status === 'awaiting_payment') return timedOut ? 'timed_out' : 'waiting';
  return 'confirmed';
}
