import type { Job } from './jobs';
import type { AdminLevel } from './permissions';
import type { ReportReason } from './reports';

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
    openReports: number;
  };
  paymentAlerts?: ReconciliationAlert | null;
  failedPayments?: number;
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
/** One job for a staff decision, in any status (A-04). Never the full address. */
export interface JobReviewDetail extends JobReviewItem { status: Job['status']; hasLiveBooking: boolean }
export interface JobReviewDetailResponse { job: JobReviewDetail }
/** `expectedStatus` is the status the moderator saw. Without it, only a job held for review can be removed. */
export type JobDecisionRequest =
  | { decision: 'release' }
  | { decision: 'remove'; reason: string; expectedStatus?: 'open' };
export interface JobDecisionResponse { job: { id: string; status: 'open' | 'cancelled' } }

/** One open report in the staff queue (A-06). A user target is a first name and id; a job target is a title and id. */
export interface ReportQueueItem {
  id: string;
  reason: ReportReason;
  details: string | null;
  reporterFirstName: string | null;
  target: { type: 'user'; id: string; firstName: string | null } | { type: 'job'; id: string; title: string };
  /** Open reports, this one included, about the same user or job. */
  openForTarget: number;
  createdAt: string;
}
export interface ReportQueueResponse { reports: ReportQueueItem[] }
export interface ReportDecisionRequest { decision: 'action' | 'dismiss'; note?: string }
export interface ReportDecisionResponse { report: { id: string; status: 'actioned' | 'dismissed' } }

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

/** A-07: a user in the staff search. The phone is masked and the surname is one letter. */
export interface AdminUserSummary {
  id: string;
  firstName: string | null;
  lastInitial: string | null;
  maskedPhone: string | null;
  roles: ('client' | 'worker')[];
  adminLevel: AdminLevel | null;
  suspended: boolean;
}
export interface AdminUserSearchResponse { users: AdminUserSummary[] }
export interface AdminUserDetail extends AdminUserSummary {
  userLevel: 1 | 2 | 3;
  idVerified: boolean;
  /** ISO time the account was suspended, null when it is not. */
  suspendedAt: string | null;
  createdAt: string;
  history: {
    jobsPosted: number;
    bookingsAsClient: number;
    bookingsAsWorker: number;
    completedBookings: number;
    openDisputes: number;
    reportsAgainst: number;
  };
}
export interface AdminUserResponse { user: AdminUserDetail }
export interface AdminSuspendRequest { suspend: boolean; reason?: string }
export interface AdminSuspendResponse { user: { id: string; suspended: boolean } }
/** A-08: a category and what it requires, active or not. */
export interface AdminCategoryRequirement { id: string; name: string; isActive: boolean }
export interface AdminCategory {
  id: string; name: string; needsReview: boolean; isActive: boolean; requirements: AdminCategoryRequirement[];
}
export interface AdminCategoriesResponse { categories: AdminCategory[] }
export interface AdminCategoryRequest { name: string; needsReview: boolean; isActive: boolean }
export interface AdminCategoryResponse { category: Omit<AdminCategory, 'requirements'> }
export interface AdminRequirementRequest { name: string; isActive: boolean }
export interface AdminRequirementResponse { requirement: AdminCategoryRequirement }

export type { Database } from './types/database.types';

export * from './constants';
export * from './dates';
export * from './permissions';
export * from './navigation';
export * from './jobs';
export * from './public-address';
export * from './calendar';
export * from './phone';
export * from './email';
export * from './ledger';
export * from './earnings';
export * from './bookings';
export * from './admin-disputes';
export * from './failed-payments';
export * from './cancellation';
export * from './profiles';
export * from './undo';
export * from './chat';
export * from './notifications';
export * from './reports';
export * from './payments';
export * from './payout-account';

export * from './support-requests';
