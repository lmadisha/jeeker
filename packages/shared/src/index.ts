import type { AdminLevel } from './permissions';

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
  paymentAlerts?: ReconciliationAlert | null;
}

export type ReconciliationStatus = 'ok' | 'differences' | 'failed';

export interface ReconciliationAlert {
  date: string;
  differenceCount: number;
  status: ReconciliationStatus;
}

export interface ReconciliationRun extends ReconciliationAlert {
  periodFrom: string;
  periodTo: string;
  checked: number;
}

export interface ReconciliationDifference {
  id: string;
  kind: 'missing_in_ledger' | 'missing_at_provider' | 'amount_mismatch';
  reference: string;
  ledgerCents: number | null;
  providerCents: number | null;
  currency: string;
}

export interface LatestReconciliationResponse {
  run: ReconciliationRun | null;
  differences: ReconciliationDifference[];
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

/** One row of the audit log (A-09): a staff action or a ledger movement. */
export type AuditLogItem =
  | {
      kind: 'admin'; id: string; action: string; actorFirstName: string | null;
      targetType: string; targetId: string; details: Record<string, unknown>; createdAt: string;
    }
  | {
      kind: 'money'; id: string; type: 'hold' | 'release' | 'fee' | 'refund';
      amountCents: number; currency: string; bookingId: string; createdAt: string;
    };
export interface AuditLogResponse { entries: AuditLogItem[]; nextCursor: string | null }
export interface StaffMember { id: string; firstName: string | null; level: AdminLevel }
export interface StaffResponse { staff: StaffMember[] }
/** A null level removes the user's staff access. */
export interface AdminLevelRequest { level: AdminLevel | null }
export interface AdminLevelResponse { user: { id: string; level: AdminLevel | null } }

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
