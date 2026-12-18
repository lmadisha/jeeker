import type { PhoneRefusal } from '../accounts/phone-gate';
import type { EmailRefusal } from '../accounts/email-gate';
import { BOOKING_PRIVATE_DETAIL_STATUSES, type Booking, type BookingDispute, type BookingListItem, type BookingRole, type BookingReview, type HireApplicationResponse, type Job, type JobApplication } from '@jeeker/shared';

export type HireResult =
  HireApplicationResponse['booking'] | 'not_found' | 'forbidden' | 'invalid_state' | 'blocked' | EmailRefusal | PhoneRefusal;

export type DisputeError = 'not_found' | 'not_disputable' | 'already_disputed';
export type ReviewResult = BookingReview | 'not_found' | 'permission_denied' | 'not_reviewable' | 'already_reviewed';

export type CompletionError = 'not_found' | 'forbidden' | 'invalid_state' | 'not_started' | 'photo_limit';

export interface StoredProofPhoto {
  id: string;
  objectPath: string;
}

export interface ProofUpload {
  objectPath: string;
  contentType: string;
  sizeBytes: number;
}

export interface BookingRecord {
  booking: Booking;
  clientId: string;
  workerId: string;
  photos: StoredProofPhoto[];
}

export interface CancellationRecord {
  clientId: string;
  workerId: string;
  status: Booking['status'];
  fundedAt: number | null;
  startsAt: number;
  priceCents: number;
  feeCents: number;
  currency: Booking['currency'];
}

export interface BookingRepository {
  findCancellation(userId: string, id: string): Promise<CancellationRecord | null>;
  find(userId: string, id: string): Promise<BookingRecord | null>;
  findForCheckout(userId: string, id: string, requireWorker?: boolean): Promise<BookingRecord | EmailRefusal | PhoneRefusal | null>;
  submitReview(userId: string, id: string, stars: number, comment: string | null): Promise<ReviewResult>;
  list(userId: string): Promise<BookingListItem[]>;
  markDone(userId: string, id: string): Promise<{ id: string } | 'invalid_state'>;
  checkProofUpload(userId: string, id: string): Promise<CompletionError | null>;
  addProofPhoto(userId: string, id: string, photo: ProofUpload, store?: () => Promise<void>): Promise<StoredProofPhoto | 'photo_limit' | 'invalid_state'>;
  storeDisputePhoto(userId: string, store: () => Promise<void>): Promise<void>;
  raiseDispute(userId: string, id: string, reason: string, photos: string[]): Promise<BookingDispute | DisputeError>;
  hire(clientId: string, applicationId: string): Promise<HireResult>;
}

export interface HireApplication {
  applicationId: string;
  jobId: string;
  clientId: string;
  workerId: string;
  jobStatus: Job['status'];
  applicationStatus: JobApplication['status'];
  priceCents: number;
  currency: Booking['currency'];
  startsAt: string | Date;
  job?: Booking['job'];
  clientFirstName?: string | null;
  workerFirstName?: string | null;
  clientPhone?: string | null;
  workerPhone?: string | null;
}

export function bookingPrivateDetails(
  booking: Pick<Booking, 'status' | 'funded_at'>,
  role: BookingRole,
  job: Booking['job'],
  first_name: string | null,
  phone: string | null | undefined,
): Pick<Booking, 'job' | 'contact'> {
  const visible = booking.funded_at !== null &&
    BOOKING_PRIVATE_DETAIL_STATUSES.includes(booking.status);
  const addressVisible = visible && (role === 'client' || booking.status !== 'completed');
  return {
    job: { ...job, address: addressVisible ? job.address : null },
    contact: visible && phone && !phone.startsWith('erased:') ? { first_name, phone } : null,
  };
}

export function bookingReadAmounts(role: BookingRole, fee_cents: number, total_cents: number) {
  return role === 'client'
    ? { role, fee_cents, total_cents }
    : { role };
}

export function unpaidBooking(
  id: string,
  jobId: string,
  price: number,
  fee: number,
  currency: Booking['currency'],
  expiresAt: string,
): HireApplicationResponse['booking'] {
  return {
    id,
    job_id: jobId,
    status: 'awaiting_payment',
    price_cents: price,
    fee_cents: fee,
    total_cents: price + fee,
    currency,
    expires_at: expiresAt,
    funded_at: null,
  };
}
