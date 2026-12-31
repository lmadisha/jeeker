import type { PhoneCodes } from './accounts/phone-codes';
import { postgresSignInAttempts, type SignInAttempts } from './accounts/sign-in-attempts';
import type { SupportRequestRepository } from './support-requests/support-request.repository';
import { createSupportRequestRoutes } from './support-requests/routes';
import { Buffer } from 'node:buffer';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import type { PaymentProvider } from '@jeeker/payments';
import { AI_DRAFT_LIMIT, AI_LIMIT_WINDOW_MS } from '@jeeker/shared';

import type { EmailCodes } from './email/codes';
import type { EmailOutbox } from './email/outbox';
import { createEmailOutboxTask } from './email/routes';
import type { AuthAdapter } from './adapters/auth';
import type { AiAdapter } from './adapters/ai';
import type { GoogleAdapter } from './adapters/google';
import type { PushAdapter } from './adapters/push';
import { FakePushAdapter } from './adapters/push.fake';
import type { DeviceRepository } from './devices/device.repository';
import { createDeviceRoutes } from './devices/routes';
import type { PayoutAccountRepository } from './payout-accounts/payout-account.repository';
import { createPayoutAccountRoute } from './payout-accounts/routes';
import type { StorageAdapter } from './adapters/storage';
import type { AdminOverviewRepository } from './admin-overview/overview.repository';
import { createAdminOverviewRoute } from './admin-overview/routes';
import type { AdminVerificationRepository } from './admin-verifications/verification.repository';
import { createAdminVerificationRoute } from './admin-verifications/routes';
import type { AdminJobRepository } from './admin-jobs/job-review.repository';
import { createAdminJobRoute } from './admin-jobs/routes';
import type { AdminDisputeRepository } from './admin-disputes/dispute.repository';
import { createAdminDisputeRoute } from './admin-disputes/routes';
import type { FailedPaymentRepository } from './admin-failed-payments/failed-payment.repository';
import { createAdminFailedPaymentRoute } from './admin-failed-payments/routes';
import type { AdminReportRepository } from './admin-reports/report-review.repository';
import { createAdminReportRoute } from './admin-reports/routes';
import type { AdminAuditRepository } from './admin-audit/audit.repository';
import { createAdminAuditRoute } from './admin-audit/routes';
import type { AdminUserRepository } from './admin-users/user-admin.repository';
import { createAdminUserRoute } from './admin-users/routes';
import type { AdminCategoryRepository } from './admin-categories/category.repository';
import { createAdminCategoryRoute } from './admin-categories/routes';
import { sendError } from './http';
import { AccountService } from './accounts/account.service';
import { accountErasure, startAccountErasure } from './accounts/erasure';
import { createSocialRoutes } from './social/routes';
import { createPhotoRoute } from './accounts/photo';
import type { IdDocumentRepository } from './id-documents/id-document.repository';
import { createIdDocumentRoute } from './id-documents/routes';
import type { CertificateRepository } from './certificates/certificate.repository';
import { createCertificateRoutes } from './certificates/routes';
import {
  createAuthRoutes,
  createEmailRoutes,
  createPhoneRoutes,
  handleGetMe,
  handlePatchMe,
  mePatchReplay,
  handlePostRoles,
  type MeDeps,
} from './accounts/routes';
import type { UserRepository } from './accounts/user.repository';
import { PayoutDispatcher } from './payouts/dispatcher';
import type { BookingRepository } from './bookings/booking.repository';
import { BookingService } from './bookings/booking.service';
import type { BlockRepository } from './blocks/block.repository';
import { createBlockRoutes } from './blocks/routes';
import { createBookingRoutes } from './bookings/routes';
import { createEarningsRoute } from './earnings/routes';
import type { EarningsRepository } from './earnings/earnings.repository';
import { createPaymentRoutes } from './payments/routes';
import type { PaymentRepository } from './payments/payment.repository';
import type { CancellationRepository } from './cancellations/cancellation.repository';
import { PostgresCancellationRepository } from './cancellations/cancellation.repository.postgres';
import { CancellationService } from './cancellations/cancellation.service';
import { RefundDispatcher } from './cancellations/refund-dispatcher';
import { createChatRoutes } from './chat/routes';
import { createNoticePush, type NoticeSink, type NotificationRepository } from './notifications/notification.repository';
import { createNotificationRoutes } from './notifications/routes';
import type { ChatRepository } from './chat/chat.repository';
import type { SystemDb } from './db';
import type { JobRepository } from './jobs/job.repository';
import { JobService } from './jobs/job.service';
import { createJobRoutes } from './jobs/routes';
import type { ProfileRepository } from './profiles/profile.repository';
import { ProfileService } from './profiles/profile.service';
import { createProfileRoutes } from './profiles/routes';
import type { OfferingRepository } from './offerings/offering.repository';
import { createOfferingRoutes } from './offerings/routes';
import type { ReportRepository } from './reports/report.repository';
import { createReportRoutes } from './reports/routes';
import { PostgresLedgerRepository } from './ledger/ledger.repository.postgres';
import { fundFromPaymentEvent, isBookingReference as isUuid } from './payments/funding.service';
import type { ReconciliationRepository } from './reconciliation/reconciliation.repository';
import { createLatestReconciliationRoute, createReconcileTask } from './reconciliation/routes';

const MAX_WEBHOOK_BYTES = 1024 * 1024;

function createPaymentWebhook(
  paymentProvider: PaymentProvider | undefined,
  systemDb: SystemDb | undefined,
  onNotice?: NoticeSink,
) {
  const funding = systemDb && { systemDb, ledger: new PostgresLedgerRepository(systemDb) };
  return async function handlePaymentWebhook(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      sendError(response, 405, 'method_not_allowed', 'Use POST for payment webhooks.');
      return;
    }

    if (!paymentProvider || !funding) {
      sendError(
        response,
        503,
        'payment_provider_unavailable',
        'Payment webhook processing is unavailable.',
      );
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    // Keep the socket open long enough to send 413 when we stop reading early.
    for await (const chunk of request.iterator({
      destroyOnReturn: false,
    }) as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_WEBHOOK_BYTES) {
        response.setHeader('Connection', 'close');
        sendError(
          response,
          413,
          'payload_too_large',
          'Payment webhook bodies must be at most 1 MiB.',
        );
        return;
      }
      chunks.push(chunk);
    }

    const result = await paymentProvider.verifyMessage(
      Buffer.concat(chunks, size),
      request.headers,
    );
    if (!result.ok) {
      sendError(
        response,
        400,
        'invalid_payment_webhook',
        'The payment webhook could not be verified.',
      );
      return;
    }

    const { event } = result;
    const outcome = await fundFromPaymentEvent(funding.systemDb, funding.ledger, event, onNotice);
    if (outcome !== 'funded' && outcome !== 'replayed' && outcome !== 'ignored_charge_failed') {
      console.error('Payment webhook alarm', outcome, {
        eventId: isUuid(event.id) ? event.id : undefined,
        bookingId: isUuid(event.reference) ? event.reference : undefined,
      });
    }
    response.writeHead(200).end();
  };
}

export interface ApiServerOptions {
  paymentProvider?: PaymentProvider;
  tasksSecret?: string;
  reconciliation?: ReconciliationRepository;
  systemDb?: SystemDb;
  signInAttemptSecret?: string;
  signInAttempts?: SignInAttempts;
  requireDurableSignInAttempts?: boolean;
  /** Header the proxy in front sets to the visitor's address, for the code limits. */
  clientIpHeader?: string;
  /** Overrides the code limits in packages/shared, for tests. */
  codeLimits?: { perVisitor?: number; smsTotal?: number; accountWrites?: number };
  payouts?: PayoutDispatcher;
  refunds?: RefundDispatcher;
  /** Applies a cancellation. Defaults to the Postgres repository when systemDb is set. */
  cancellations?: CancellationRepository;
  /** Direct or session-pooled URL for LISTEN in a long-lived API process. */
  payoutListenUrl?: string;
  auth?: AuthAdapter;
  /** Sign in with Google. Also needs allowedOrigin (the web address) and signInAttemptSecret. */
  google?: GoogleAdapter;
  emailCodes?: EmailCodes;
  phoneCodes?: PhoneCodes;
  emailOutbox?: EmailOutbox;
  kickEmailOutbox?: () => void;
  storage?: StorageAdapter;
  devices?: DeviceRepository;
  payoutAccounts?: PayoutAccountRepository;
  push?: PushAdapter;
  /** Optional. Without it, job reasons come from the rules. */
  ai?: AiAdapter;
  users?: UserRepository;
  accountErasureEnabled?: boolean;
  idDocuments?: IdDocumentRepository;
  certificates?: CertificateRepository;
  jobs?: JobRepository;
  profiles?: ProfileRepository;
  offerings?: OfferingRepository;
  reports?: ReportRepository;
  supportRequests?: SupportRequestRepository;
  blocks?: BlockRepository;
  bookings?: BookingRepository;
  earnings?: EarningsRepository;
  payments?: PaymentRepository;
  chats?: ChatRepository;
  notifications?: NotificationRepository;
  adminOverview?: AdminOverviewRepository;
  adminVerifications?: AdminVerificationRepository;
  adminJobs?: AdminJobRepository;
  adminDisputes?: AdminDisputeRepository;
  failedPayments?: FailedPaymentRepository;
  adminReports?: AdminReportRepository;
  adminAudit?: AdminAuditRepository;
  adminUsers?: AdminUserRepository;
  adminCategories?: AdminCategoryRepository;
  /** Browser origin allowed to call the API (CORS). Unset in production, where web and API share a domain. */
  allowedOrigin?: string;
  /** Base for app return links, default jeeker:// (APP_RETURN_URL). */
  appReturnUrl?: string;
  /** Override the API clock for tests. */
  now?: () => number;
}

function createLiveDispatcher(systemDb?: SystemDb, provider?: PaymentProvider) {
  return systemDb && provider && new PayoutDispatcher(systemDb, provider, {
    mode: 'live',
    liveEnabled: process.env.PAYOUTS_LIVE === 'true',
  });
}

function createRefundDispatcher(systemDb?: SystemDb, provider?: PaymentProvider) {
  return systemDb && provider && new RefundDispatcher(systemDb, provider, {
    mode: 'live',
    liveEnabled: process.env.REFUNDS_LIVE === 'true',
  });
}

export function createApiHandler({
  paymentProvider,
  tasksSecret,
  reconciliation,
  systemDb,
  payouts = createLiveDispatcher(systemDb, paymentProvider),
  refunds = createRefundDispatcher(systemDb, paymentProvider),
  auth,
  google,
  emailCodes,
  phoneCodes,
  signInAttemptSecret,
  signInAttempts,
  requireDurableSignInAttempts,
  clientIpHeader,
  codeLimits,
  emailOutbox,
  kickEmailOutbox = emailOutbox?.kick,
  storage,
  devices,
  payoutAccounts,
  push = new FakePushAdapter(),
  ai,
  cancellations = systemDb && new PostgresCancellationRepository(
    systemDb, new PostgresLedgerRepository(systemDb), createNoticePush(devices, push, kickEmailOutbox),
  ),
  users,
  accountErasureEnabled = true,
  idDocuments,
  certificates,
  jobs,
  profiles,
  offerings,
  reports,
  supportRequests,
  blocks,
  bookings,
  earnings,
  payments,
  chats,
  notifications,
  adminOverview,
  adminVerifications,
  adminJobs,
  adminDisputes,
  failedPayments,
  adminReports,
  adminAudit,
  adminUsers,
  adminCategories,
  allowedOrigin,
  appReturnUrl,
  now,
}: ApiServerOptions = {}) {
  // ponytail: in-memory, per process. Replace with a table once the database repository lands.
  const replays: MeDeps['replays'] = new Map();
  const patchReplay = mePatchReplay();
  const policyUrls = Object.fromEntries(
    Object.entries({
      terms: process.env.TERMS_URL,
      privacy: process.env.PRIVACY_URL,
      cancellation: process.env.CANCELLATION_POLICY_URL,
    }).filter(([, value]) => {
      if (!value) return false;
      const protocol = URL.parse(value)?.protocol;
      return protocol === 'https:' || protocol === 'http:';
    }),
  );
  const attemptStore = signInAttempts ?? (systemDb && signInAttemptSecret && Buffer.byteLength(signInAttemptSecret) >= 32
    ? postgresSignInAttempts(systemDb) : requireDurableSignInAttempts ? null : undefined);
  const service = new AccountService(users, auth, now, emailCodes, attemptStore, signInAttemptSecret, phoneCodes, codeLimits);
  const erasure = accountErasure(service, accountErasureEnabled ? users : undefined, storage);
  const authRoutes = createAuthRoutes({ service, clientIpHeader, now });
  const socialRoutes = createSocialRoutes({
    service, google, webOrigin: allowedOrigin, secret: signInAttemptSecret, clientIpHeader, now,
  });
  const phoneRoutes = createPhoneRoutes({ service, clientIpHeader, policyUrls, storage, now });
  const emailRoutes = createEmailRoutes({ service, clientIpHeader, policyUrls, storage, now });
  const deviceRoute = createDeviceRoutes(service, devices, push);
  const payoutAccountRoute = createPayoutAccountRoute(service, payoutAccounts, paymentProvider);
  const uploadPhoto = createPhotoRoute({ service, storage });
  const certificateRoutes = createCertificateRoutes({ service, storage }, certificates);
  const idDocumentRoute = createIdDocumentRoute({ service, storage }, idDocuments);
  const jobRoutes = createJobRoutes({
    accounts: service,
    jobs: new JobService(jobs, ai, now,
      (userId) => service.waitFor('draft-note', userId, AI_DRAFT_LIMIT, AI_LIMIT_WINDOW_MS)),
    storage,
    now,
  });
  const profileRoute = createProfileRoutes({
    accounts: service,
    profiles: new ProfileService(profiles),
    storage,
    offerings,
  });
  const manageBlock = createBlockRoutes(service, blocks);
  const support = createSupportRequestRoutes(service, supportRequests);
  const postReport = createReportRoutes(service, reports);
  const offeringRoutes = createOfferingRoutes({ accounts: service, offerings, storage });
  const bookingRoutes = createBookingRoutes({
    accounts: service,
    bookings: new BookingService(bookings, paymentProvider, allowedOrigin, storage, now, systemDb, payouts, appReturnUrl),
    cancellations: new CancellationService(cancellations, { refunds, payouts }, now),
  });
  const earningsRoute = createEarningsRoute(service, earnings);
  const paymentRoute = createPaymentRoutes(service, payments);
  const chatRoutes = createChatRoutes(service, chats, storage);
  const adminOverviewRoute = createAdminOverviewRoute(service, adminOverview, reconciliation, failedPayments);
  const latestReconciliationRoute = createLatestReconciliationRoute(service, reconciliation);
  const emailOutboxTask = createEmailOutboxTask(tasksSecret, emailOutbox);
  const reconcileTask = createReconcileTask(tasksSecret, paymentProvider, reconciliation, now);
  const adminVerificationRoute = createAdminVerificationRoute(service, adminVerifications, storage);
  const adminJobRoute = createAdminJobRoute(service, adminJobs);
  const adminDisputeRoute = createAdminDisputeRoute(service, adminDisputes, storage, { refunds, payouts });
  const adminFailedPaymentRoute = createAdminFailedPaymentRoute(service, failedPayments);
  const adminReportRoute = createAdminReportRoute(service, adminReports);
  const adminAuditRoute = createAdminAuditRoute(service, adminAudit);
  const adminUserRoute = createAdminUserRoute(service, adminUsers);
  const adminCategoryRoute = createAdminCategoryRoute(service, adminCategories);
  const notificationRoute = createNotificationRoutes(service, notifications);
  const handlePaymentWebhook = createPaymentWebhook(
    paymentProvider, systemDb, createNoticePush(devices, push, kickEmailOutbox),
  );
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url?.split('?', 1)[0];
    if (allowedOrigin && request.headers.origin === allowedOrigin) {
      response.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      response.setHeader('Vary', 'Origin');
      if (request.method === 'OPTIONS') {
        response.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key',
        });
        response.end();
        return;
      }
    }
    if (request.method === 'GET' && path === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (path === '/v1/tasks/email-outbox') {
      void emailOutboxTask(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not drain the email outbox.');
      });
      return;
    }

    if (path === '/v1/tasks/reconcile') {
      void reconcileTask(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not save payment reconciliation.');
      });
      return;
    }

    if (path === '/v1/webhooks/payments') {
      void handlePaymentWebhook(request, response).catch(() => {
        // Never log the error object: database errors can echo row values.
        console.error('Payment webhook processing failed');
        if (!response.destroyed) {
          sendError(response, 500, 'internal_error', 'Payment webhook processing failed.');
        }
      });
      return;
    }

    if (path === '/v1/me/social' || path === '/v1/auth/social' || path?.startsWith('/v1/auth/social/')) {
      void socialRoutes(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not sign in.');
      });
      return;
    }

    if (path === '/v1/auth/pin' || path === '/v1/auth/session') {
      void authRoutes(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not sign in.');
      });
      return;
    }

    if (path === '/v1/admin/overview') {
      void adminOverviewRoute(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load the admin overview.');
      });
      return;
    }

    if (path === '/v1/admin/reconciliation/latest') {
      void latestReconciliationRoute(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load payment reconciliation.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/(verifications|certificates)(\/|$)/.test(path)) {
      // Discard provider and database errors here: they may contain the document path or a signed link.
      void adminVerificationRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the verification request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/jobs(\/|$)/.test(path)) {
      void adminJobRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the job review request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/failed-payments(\/|$)/.test(path)) {
      void adminFailedPaymentRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the payment request.');
      });
      return;
    }
    if (path && /^\/v1\/admin\/disputes(\/|$)/.test(path)) {
      void adminDisputeRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the dispute request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/reports(\/|$)/.test(path)) {
      void adminReportRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the report request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/(audit-log|staff|users\/[^/]+\/admin-level)$/.test(path)) {
      void adminAuditRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the audit request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/users(\/[^/]+(\/suspend)?)?$/.test(path)) {
      void adminUserRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the user request.');
      });
      return;
    }

    if (path && /^\/v1\/admin\/categories(\/|$)/.test(path)) {
      void adminCategoryRoute(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the category request.');
      });
      return;
    }

    if (path === '/v1/me/phone' || path === '/v1/me/phone/verify') {
      void phoneRoutes(request, response, path.endsWith('/verify')).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the phone request.');
      });
      return;
    }

    if (path === '/v1/me/email' || path === '/v1/me/email/verify') {
      void emailRoutes(request, response, path.endsWith('/verify')).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the email request.');
      });
      return;
    }

    if (path === '/v1/me') {
      const patch = request.method === 'PATCH';
      if (request.method !== 'GET' && !patch) {
        response.setHeader('Allow', 'GET, PATCH');
        sendError(response, 405, 'method_not_allowed', 'Use GET or PATCH for /v1/me.');
        return;
      }
      void (patch ? handlePatchMe : handleGetMe)(request, response, {
        service,
        patchReplay,
        policyUrls,
        now,
        storage,
      }).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not load the account.');
      });
      return;
    }

    if (path === '/v1/me/delete') {
      void erasure.handle(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process account deletion.');
      });
      return;
    }

    const devicePath = path?.match(/^\/v1\/me\/devices(?:\/([^/]+))?$/);
    if (devicePath) {
      void deviceRoute(request, response, devicePath[1]).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not process the push device request.');
      });
      return;
    }

    if (path === '/v1/me/payout-account') {
      // Provider and database errors can quote bank details, so none is logged or returned.
      void payoutAccountRoute(request, response).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not process the payout account request.');
      });
      return;
    }

    const certificatePath = path?.match(/^\/v1\/me\/certificates(?:\/([^/]+))?$/);
    if (certificatePath) {
      // Storage and database errors can contain private certificate data.
      void certificateRoutes(request, response, certificatePath[1]).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the certificate.');
      });
      return;
    }

    if (path === '/v1/me/id-document') {
      if (request.method !== 'GET' && request.method !== 'PUT') {
        response.setHeader('Allow', 'GET, PUT');
        sendError(response, 405, 'method_not_allowed', 'Use GET or PUT for /v1/me/id-document.');
        return;
      }
      // Discard provider and database errors here: they may contain the document path.
      void idDocumentRoute(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the ID document.');
      });
      return;
    }

    if (path === '/v1/me/photo') {
      if (request.method !== 'PUT') {
        response.setHeader('Allow', 'PUT');
        sendError(response, 405, 'method_not_allowed', 'Use PUT for /v1/me/photo.');
        return;
      }
      void uploadPhoto(request, response).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not upload the profile photo.');
      });
      return;
    }

    const blockTarget = path?.match(/^\/v1\/blocks\/([^/]+)$/)?.[1];
    if (blockTarget !== undefined) {
      if (request.method !== 'GET' && request.method !== 'PUT' && request.method !== 'DELETE') {
        response.setHeader('Allow', 'GET, PUT, DELETE');
        return sendError(response, 405, 'method_not_allowed', 'Use GET, PUT or DELETE for a block.');
      }
      void manageBlock(request, response, blockTarget).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not access the block.');
      });
      return;
    }

    if (path === '/v1/support-requests' || path === '/v1/support-requests/mine'
      || (path && /^\/v1\/admin\/support-requests(\/|$)/.test(path))) {
      return void support(request, response, path).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the support request.');
      });
    }

    if (path === '/v1/reports') {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return sendError(response, 405, 'method_not_allowed', 'Use POST to create a report.');
      }
      void postReport(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not send the report.');
      });
      return;
    }

    const offeringMediaPath = path?.match(/^\/v1\/me\/offerings\/([^/]+)\/media(?:\/([^/]+))?$/);
    if (offeringMediaPath) {
      const categoryId = offeringMediaPath[1]!;
      const mediaId = offeringMediaPath[2];
      const method = mediaId === undefined ? 'POST' : 'DELETE';
      if (request.method !== method) {
        response.setHeader('Allow', method);
        sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
        return;
      }
      const pending = mediaId === undefined
        ? offeringRoutes.upload(request, response, categoryId)
        : offeringRoutes.remove(request, response, categoryId, mediaId);
      void pending.catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not change the offering media.');
      });
      return;
    }

    const offeringPath = path?.match(/^\/v1\/me\/offerings(?:\/([^/]+))?$/);
    if (offeringPath) {
      const id = offeringPath[1];
      const method = id === undefined ? 'GET' : 'PUT';
      if (request.method !== method) {
        response.setHeader('Allow', method);
        sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
        return;
      }
      const pending =
        id === undefined
          ? offeringRoutes.list(request, response)
          : offeringRoutes.save(request, response, id);
      void pending.catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not save the offering.');
      });
      return;
    }

    if (path === '/v1/me/roles') {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST for /v1/me/roles.');
        return;
      }
      void handlePostRoles(request, response, { service, replays }).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not change the account.');
      });
      return;
    }

    const hireId = path?.match(/^\/v1\/applications\/([^/]+)\/hire$/)?.[1];
    if (hireId !== undefined) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST to hire an applicant.');
        return;
      }
      void bookingRoutes.hire(request, response, hireId).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not hire this applicant.');
      });
      return;
    }

    const checkoutId = path?.match(/^\/v1\/bookings\/([^/]+)\/checkout$/)?.[1];
    if (checkoutId !== undefined) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST to resume checkout.');
        return;
      }
      void bookingRoutes.checkout(request, response, checkoutId).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not resume checkout.');
      });
      return;
    }

    const dispute = path?.match(/^\/v1\/bookings\/([^/]+)\/(dispute|dispute-photos)$/);
    if (dispute) {
      response.setHeader('Cache-Control', 'no-store');
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST for booking disputes.');
        return;
      }
      const handler = dispute[2] === 'dispute' ? bookingRoutes.dispute : bookingRoutes.disputePhoto;
      void handler(request, response, dispute[1]!).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the booking dispute.');
      });
      return;
    }

    const reviewId = path?.match(/^\/v1\/bookings\/([^/]+)\/review$/)?.[1];
    if (reviewId !== undefined) {
      response.setHeader('Cache-Control', 'no-store');
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST to submit a review.');
        return;
      }
      void bookingRoutes.submitReview(request, response, reviewId).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not submit the review.');
      });
      return;
    }

    const completion = path?.match(/^\/v1\/bookings\/([^/]+)\/(mark-done|proof-photos|confirm|cancel)$/);
    if (completion) {
      response.setHeader('Cache-Control', 'no-store');
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', 'Use POST to update booking completion.');
        return;
      }
      const handler = completion[2] === 'confirm' ? bookingRoutes.confirm
        : completion[2] === 'cancel' ? bookingRoutes.cancel
        : completion[2] === 'mark-done' ? bookingRoutes.markDone : bookingRoutes.proofPhoto;
      void handler(request, response, completion[1]!).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not update booking completion.');
      });
      return;
    }

    const threadId = path?.match(/^\/v1\/threads\/([^/]+)\/messages$/)?.[1];
    if (path === '/v1/threads' || threadId !== undefined) {
      if (request.method !== 'GET' && !(threadId !== undefined && request.method === 'POST')) {
        response.setHeader('Allow', threadId === undefined ? 'GET' : 'GET, POST');
        sendError(response, 405, 'method_not_allowed', 'This method is unavailable for chat.');
        return;
      }
      void chatRoutes(request, response, threadId).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load the conversation.');
      });
      return;
    }

    const notificationsPath = path?.match(/^\/v1\/notifications(\/read)?$/);
    if (notificationsPath) {
      void notificationRoute(request, response, notificationsPath[1] ? 'read' : undefined).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load notifications.');
      });
      return;
    }

    if (path === '/v1/me/earnings') {
      void earningsRoute(request, response).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load earnings.');
      });
      return;
    }

    const paymentPath = path?.match(/^\/v1\/me\/payments(?:\/([^/]+)\/receipt)?$/);
    if (paymentPath) {
      void paymentRoute(request, response, paymentPath[1]).catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load payments.');
      });
      return;
    }

    const bookingId = path?.match(/^\/v1\/bookings\/([^/]+)$/)?.[1];
    const quoteId = path?.match(/^\/v1\/bookings\/([^/]+)\/cancellation-quote$/)?.[1];
    if (path === '/v1/bookings' || bookingId !== undefined || quoteId !== undefined) {
      response.setHeader('Cache-Control', 'no-store');
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        sendError(response, 405, 'method_not_allowed', 'Use GET to read a booking.');
        return;
      }
      const read = quoteId !== undefined
        ? bookingRoutes.cancellationQuote(request, response, quoteId)
        : bookingId === undefined
          ? bookingRoutes.list(request, response)
          : bookingRoutes.find(request, response, bookingId);
      void read.catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not load bookings.');
      });
      return;
    }

    const workerId = path?.match(/^\/v1\/workers\/([^/]+)\/profile$/)?.[1];
    if (workerId !== undefined) {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        sendError(response, 405, 'method_not_allowed', 'Use GET to read a profile.');
        return;
      }
      void profileRoute(request, response, workerId).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', 'Could not load the profile.');
      });
      return;
    }

    const withdrawalId = path?.match(/^\/v1\/applications\/([^/]+)\/withdraw$/)?.[1];
    if (path === '/v1/applications/mine' || withdrawalId !== undefined) {
      response.setHeader('Cache-Control', 'no-store');
      const method = withdrawalId === undefined ? 'GET' : 'POST';
      if (request.method !== method) {
        response.setHeader('Allow', method);
        sendError(response, 405, 'method_not_allowed', 'This method is unavailable for this endpoint.');
        return;
      }
      const result = withdrawalId === undefined
        ? jobRoutes.myApplications(request, response)
        : jobRoutes.withdraw(request, response, withdrawalId);
      void result.catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not process the application request.');
      });
      return;
    }

    const reviewMatch = path?.match(/^\/v1\/applications\/([^/]+)\/(shortlist|reject)$/);
    if (reviewMatch) {
      const reject = reviewMatch[2] === 'reject';
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendError(response, 405, 'method_not_allowed', reject ? 'Use POST to reject an application.' : 'Use POST to update the shortlist.');
        return;
      }
      void jobRoutes.reviewApplication(request, response, reviewMatch[1]!, reject).catch(() => {
        if (!response.destroyed)
          sendError(response, 500, 'internal_error', reject ? 'Could not reject the application.' : 'Could not update the shortlist.');
      });
      return;
    }

    const openJobId = path?.match(/^\/v1\/jobs\/open\/([^/]+)$/)?.[1];
    const openJobsPath =
      path === '/v1/jobs/open' || (openJobId !== undefined && openJobId !== 'applicants');
    const jobMatch = openJobsPath
      ? undefined
      : path?.match(/^\/v1\/jobs\/([^/]+)(?:\/(cancel|applications|applicants|draft-note))?$/);
    const jobsPath = path === '/v1/jobs';
    const recommendationsPath = path === '/v1/recommendations/jobs';
    if (path === '/v1/categories' || jobsPath || openJobsPath || recommendationsPath || jobMatch) {
      const action = jobMatch?.[2];
      const methods = jobMatch
        ? action === 'applicants'
          ? ['GET']
          : action
            ? ['POST']
            : ['GET', 'PATCH']
        : jobsPath
          ? ['GET', 'POST']
          : ['GET'];
      if (!methods.includes(request.method ?? '')) {
        response.setHeader('Allow', methods.join(', '));
        sendError(
          response,
          405,
          'method_not_allowed',
          'This method is unavailable for this endpoint.',
        );
        return;
      }
      const route = openJobsPath
        ? jobRoutes.browse
        : jobsPath
          ? request.method === 'GET'
            ? jobRoutes.list
            : jobRoutes.post
          : jobRoutes.categories;
      const pending = jobMatch
        ? action === 'applicants'
          ? jobRoutes.applicants(request, response, jobMatch[1]!)
          : action === 'draft-note'
            ? jobRoutes.draftNote(request, response, jobMatch[1]!)
            : action === 'applications'
            ? jobRoutes.apply(request, response, jobMatch[1]!)
            : jobRoutes.byId(request, response, jobMatch[1]!, action === 'cancel')
        : recommendationsPath
          ? jobRoutes.recommend(request, response)
          : route(request, response, openJobId);
      void pending.catch(() => {
        if (!response.destroyed) sendError(response, 500, 'internal_error', 'Could not load jobs.');
      });
      return;
    }

    response.writeHead(404).end();
  };
  return Object.assign(handler, { erasure });
}

export function createApiServer(options: ApiServerOptions = {}) {
  const payouts = options.payouts ?? createLiveDispatcher(options.systemDb, options.paymentProvider);
  const refunds = options.refunds ?? createRefundDispatcher(options.systemDb, options.paymentProvider);
  const handler = createApiHandler({ ...options, payouts, refunds });
  const server = createServer(handler);
  if (options.users && options.storage && options.accountErasureEnabled !== false) {
    server.once('listening', () => server.once('close', startAccountErasure(handler.erasure)));
  }
  const { payoutListenUrl, emailOutbox } = options;
  if (emailOutbox) {
    server.once('listening', () => server.once('close', emailOutbox.start()));
  }
  if (payouts && payoutListenUrl) {
    server.once('listening', () => server.once('close', payouts.start(payoutListenUrl)));
  }
  // The same long-lived process that listens for payouts sweeps pending refunds.
  if (refunds && payoutListenUrl) {
    server.once('listening', () => server.once('close', refunds.start()));
  }
  return server;
}
