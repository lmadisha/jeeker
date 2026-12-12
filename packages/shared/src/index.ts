export interface Money {
  /** Whole cents, represented as a safe integer. */
  readonly cents: number;
  /** Three-letter ISO 4217 currency code. */
  readonly currency: string;
}

export interface AdminOverviewResponse {
  queues: {
    jobsInReview: number;
    openDisputes: number;
    pendingVerifications: number;
  };
}

/** One pending item in the staff verification queue. A certificate also names its requirement and category. */
export interface VerificationItem {
  id: string;
  kind: 'id_document' | 'certificate';
  userId: string;
  firstName: string | null;
  submittedAt: string;
  requirementName?: string;
  categoryName?: string;
}
export interface VerificationQueueResponse { verifications: VerificationItem[] }
export interface VerificationImageResponse { url: string; expiresAt: string }
export type VerificationDecisionRequest = { decision: 'approve' } | { decision: 'reject'; reason: string };
export interface VerificationDecisionResponse { verification: { id: string; status: 'approved' | 'rejected' } }

/** One job held for review (A-04). Never the full address. */
export interface JobReviewItem {
  id: string;
  title: string;
  description: string;
  categoryName: string;
  startsAt: string;
  priceCents: number;
  currency: string;
  area: string | null;
  clientFirstName: string | null;
  createdAt: string;
}
export interface JobReviewQueueResponse { jobs: JobReviewItem[] }
export type JobDecisionRequest = { decision: 'release' } | { decision: 'remove'; reason: string };
export interface JobDecisionResponse { job: { id: string; status: 'open' | 'cancelled' } }

export type { Database } from './types/database.types';

export * from './constants';
export * from './dates';
export * from './permissions';
export * from './jobs';
export * from './calendar';
export * from './phone';
export * from './ledger';
export * from './earnings';
export * from './bookings';
export * from './cancellation';
export * from './profiles';
export * from './undo';
export * from './chat';
export * from './notifications';
export * from './reports';
export * from './payments';
export * from './payout-account';
