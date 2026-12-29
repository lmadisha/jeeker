export const FAILED_PAYMENT_KINDS = ['refund', 'payout', 'unmatched_charge'] as const;
export type FailedPaymentKind = (typeof FAILED_PAYMENT_KINDS)[number];

/** A payment that Jeeker could not send (A-11). */
export interface FailedPayment {
  kind: FailedPaymentKind;
  /** The booking for a refund or payout, the row for an unmatched charge. */
  id: string;
  bookingId: string | null;
  /** The reference and the ID that came with an unmatched charge. For the others the reference is the booking. */
  reference: string;
  providerEventId: string | null;
  jobTitle: string | null;
  amountCents: number;
  currency: string;
  reason: 'unknown_booking' | 'not_payable' | 'amount_mismatch' | 'duplicate_charge' | null;
  attempts: number;
  errorCode: string | null;
  failedAt: string;
}
export interface FailedPaymentsResponse { payments: FailedPayment[] }
export interface RetryFailedPaymentResponse { queued: true }
