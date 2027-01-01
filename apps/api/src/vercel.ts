import { createPhoneCodes } from './accounts/phone-codes';
import { createPhoneAdapters } from './adapters/phone';
import { createEmailAdapter } from './adapters/email';
import { createGoogleAdapter } from './adapters/google';
import { createEmailCodes } from './email/codes';
import { createEmailOutbox } from './email/outbox';
import { createDb, createSystemDb } from './db';
import { createNoticePush } from './notifications/notification.repository';
import { PostgresReconciliationRepository } from './reconciliation/reconciliation.repository.postgres';
import { PostgresAdminOverviewRepository } from './admin-overview/overview.repository.postgres';
import { PostgresAdminVerificationRepository } from './admin-verifications/verification.repository.postgres';
import { PostgresAdminJobRepository } from './admin-jobs/job-review.repository.postgres';
import { PostgresAdminDisputeRepository } from './admin-disputes/dispute.repository.postgres';
import { PostgresFailedPaymentRepository } from './admin-failed-payments/failed-payment.repository.postgres';
import { PostgresAdminReportRepository } from './admin-reports/report-review.repository.postgres';
import { PostgresAdminAuditRepository } from './admin-audit/audit.repository.postgres';
import { PostgresAdminCategoryRepository } from './admin-categories/category.repository.postgres';
import { PostgresNotificationRepository } from './notifications/notification.repository.postgres';
import { configuredStorage } from './adapters/storage.gcs';
import { PostgresChatRepository } from './chat/chat.repository.postgres';
import { configuredPush } from './adapters/push.expo';
import { FakePushAdapter } from './adapters/push.fake';
import { PostgresDeviceRepository } from './devices/device.repository.postgres';
import { PostgresPayoutAccountRepository } from './payout-accounts/payout-account.repository.postgres';
import { PostgresBookingRepository } from './bookings/booking.repository.postgres';
import { PostgresEarningsRepository } from './earnings/earnings.repository.postgres';
import { PostgresPaymentRepository } from './payments/payment.repository.postgres';
import { PostgresJobRepository } from './jobs/job.repository.postgres';
import { PostgresProfileRepository } from './profiles/profile.repository.postgres';
import { PostgresOfferingRepository } from './offerings/offering.repository.postgres';
import { PostgresBlockRepository } from './blocks/block.repository.postgres';
import { PostgresReportRepository } from './reports/report.repository.postgres';
import { PostgresSupportRequestRepository } from './support-requests/support-request.repository.postgres';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { PostgresCertificateRepository } from './certificates/certificate.repository.postgres';
import { PostgresIdDocumentRepository } from './id-documents/id-document.repository.postgres';
import { createApiHandler } from './server';

const { DATABASE_URL } = process.env;

// Vercel Node function entry. Never read `request.body` here or in the handler:
// Vercel parses it lazily, and the payment webhook needs the raw stream.
const systemDb = process.env.SYSTEM_DATABASE_URL
  ? createSystemDb(process.env.SYSTEM_DATABASE_URL)
  : undefined;
if (DATABASE_URL && !systemDb) throw new Error('SYSTEM_DATABASE_URL is required with DATABASE_URL.');
const db = DATABASE_URL && systemDb ? createDb(DATABASE_URL, systemDb) : undefined;
const push = configuredPush() ?? new FakePushAdapter();
const devices = db && systemDb && new PostgresDeviceRepository(db, systemDb);
const emailAdapter = createEmailAdapter(process.env);
const emailOutbox = createEmailOutbox(systemDb, emailAdapter, process.env.APP_PUBLIC_URL);
// Register the background promise with Vercel's request context so the Node
// function can finish the kick after sending its response. No interval runs here.
const requestContext = Symbol.for('@vercel/request-context');
const kickEmailOutbox = emailOutbox && (() => {
  const runtime = globalThis as typeof globalThis & {
    [requestContext]?: { get(): { waitUntil(work: Promise<void>): void } | undefined };
  };
  const context = runtime[requestContext]?.get();
  emailOutbox.kick((work) => context?.waitUntil(work));
});
const onNotice = createNoticePush(devices, push, kickEmailOutbox);
export default createApiHandler({
  google: createGoogleAdapter(process.env),
  phoneCodes: createPhoneCodes(createPhoneAdapters(process.env), process.env.EMAIL_CODE_SECRET),
  emailCodes: createEmailCodes(emailAdapter, process.env.EMAIL_CODE_SECRET, {
    publicUrl: process.env.APP_PUBLIC_URL,
  }),
  signInAttemptSecret: process.env.EMAIL_CODE_SECRET,
  requireDurableSignInAttempts: true,
  // Vercel overwrites x-real-ip, so a caller cannot fake it.
  clientIpHeader: 'x-real-ip',
  systemDb,
  emailOutbox,
  kickEmailOutbox,
  tasksSecret: process.env.TASKS_SECRET,
  reconciliation: db && systemDb && new PostgresReconciliationRepository(db, systemDb),
  allowedOrigin: process.env.WEB_ORIGIN,
  appReturnUrl: process.env.APP_RETURN_URL,
  storage: configuredStorage(),
  push,
  devices,
  payoutAccounts: db && new PostgresPayoutAccountRepository(db),
  adminOverview: db && new PostgresAdminOverviewRepository(db),
  adminVerifications: db && new PostgresAdminVerificationRepository(db, onNotice),
  adminJobs: db && new PostgresAdminJobRepository(db, onNotice),
  adminDisputes: db && new PostgresAdminDisputeRepository(db),
  failedPayments: db && new PostgresFailedPaymentRepository(db),
  adminReports: db && new PostgresAdminReportRepository(db),
  adminAudit: db && new PostgresAdminAuditRepository(db),
  adminCategories: db && new PostgresAdminCategoryRepository(db),
  notifications: db && new PostgresNotificationRepository(db),
  users: db && systemDb && new PostgresUserRepository(db, systemDb),
  certificates: db && new PostgresCertificateRepository(db),
  idDocuments: db && new PostgresIdDocumentRepository(db),
  jobs: db && new PostgresJobRepository(db, onNotice),
  profiles: db && new PostgresProfileRepository(db),
  offerings: db && new PostgresOfferingRepository(db),
  blocks: db && new PostgresBlockRepository(db),
  supportRequests: db && new PostgresSupportRequestRepository(db),
  reports: db && new PostgresReportRepository(db),
  bookings: db && new PostgresBookingRepository(db, onNotice),
  earnings: db && new PostgresEarningsRepository(db),
  payments: db && new PostgresPaymentRepository(db),
  chats: db && new PostgresChatRepository(db, onNotice),
});
