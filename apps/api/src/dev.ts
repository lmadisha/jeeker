import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';

import { createEmailAdapter } from './adapters/email';
import { createGoogleAdapter } from './adapters/google';
import { fakeGoogle } from './adapters/google.fake';
import { FakeEmailAdapter } from './adapters/email.fake';
import { createEmailCodes } from './email/codes';
import { createEmailOutbox } from './email/outbox';
import { InMemoryUserRepository } from './accounts/user.repository.fake';
import { startAccountErasure } from './accounts/erasure';
import { InMemoryCertificateRepository } from './certificates/certificate.repository.fake';
import { InMemoryIdDocumentRepository } from './id-documents/id-document.repository.fake';
import { PostgresCertificateRepository } from './certificates/certificate.repository.postgres';
import { PostgresIdDocumentRepository } from './id-documents/id-document.repository.postgres';
import { PostgresUserRepository } from './accounts/user.repository.postgres';
import { createPhoneCodes } from './accounts/phone-codes';
import { createPhoneAdapters } from './adapters/phone';
import { fakePhoneAdapters } from './adapters/phone.fake';
import { FakeStorageAdapter } from './adapters/storage.fake';
import { configuredStorage } from './adapters/storage.gcs';
import { InMemoryChatRepository } from './chat/chat.repository.fake';
import { PostgresChatRepository } from './chat/chat.repository.postgres';
import { FakeAiAdapter } from './adapters/ai.fake';
import { configuredPush } from './adapters/push.expo';
import { FakePushAdapter } from './adapters/push.fake';
import { createNoticePush } from './notifications/notification.repository';
import { InMemoryNotificationRepository } from './notifications/notification.repository.fake';
import { InMemoryAdminOverviewRepository } from './admin-overview/overview.repository.fake';
import { InMemoryLedgerRepository } from './ledger/ledger.repository.fake';
import { InMemoryReconciliationRepository } from './reconciliation/reconciliation.repository.fake';
import { PostgresReconciliationRepository } from './reconciliation/reconciliation.repository.postgres';
import { PostgresAdminOverviewRepository } from './admin-overview/overview.repository.postgres';
import { InMemoryAdminVerificationRepository } from './admin-verifications/verification.repository.fake';
import { PostgresAdminVerificationRepository } from './admin-verifications/verification.repository.postgres';
import { InMemoryAdminJobRepository } from './admin-jobs/job-review.repository.fake';
import { PostgresAdminJobRepository } from './admin-jobs/job-review.repository.postgres';
import { InMemoryAdminDisputeRepository } from './admin-disputes/dispute.repository.fake';
import { InMemoryAdminAuditRepository } from './admin-audit/audit.repository.fake';
import { PostgresAdminDisputeRepository } from './admin-disputes/dispute.repository.postgres';
import { InMemoryFailedPaymentRepository } from './admin-failed-payments/failed-payment.repository.fake';
import { PostgresFailedPaymentRepository } from './admin-failed-payments/failed-payment.repository.postgres';
import { PostgresAdminAuditRepository } from './admin-audit/audit.repository.postgres';
import { InMemoryAdminUserRepository } from './admin-users/user-admin.repository.fake';
import { PostgresAdminUserRepository } from './admin-users/user-admin.repository.postgres';
import { InMemoryAdminCategoryRepository } from './admin-categories/category.repository.fake';
import { PostgresAdminCategoryRepository } from './admin-categories/category.repository.postgres';
import { PostgresNotificationRepository } from './notifications/notification.repository.postgres';
import { PostgresDeviceRepository } from './devices/device.repository.postgres';
import { InMemoryDeviceRepository } from './devices/device.repository.fake';
import { InMemoryPayoutAccountRepository } from './payout-accounts/payout-account.repository.fake';
import { PostgresPayoutAccountRepository } from './payout-accounts/payout-account.repository.postgres';
import { PostgresBookingRepository } from './bookings/booking.repository.postgres';
import { InMemoryEarningsRepository } from './earnings/earnings.repository.fake';
import { PostgresEarningsRepository } from './earnings/earnings.repository.postgres';
import { PostgresPaymentRepository } from './payments/payment.repository.postgres';
import { InMemoryPaymentRepository } from './payments/payment.repository.fake';
import { appReturnBase } from './bookings/booking.service';
import { InMemoryJobRepository } from './jobs/job.repository.fake';
import { PostgresJobRepository } from './jobs/job.repository.postgres';
import { InMemoryProfileRepository } from './profiles/profile.repository.fake';
import { PostgresProfileRepository } from './profiles/profile.repository.postgres';
import { InMemoryOfferingRepository } from './offerings/offering.repository.fake';
import { PostgresOfferingRepository } from './offerings/offering.repository.postgres';
import { InMemoryBlockRepository } from './blocks/block.repository.fake';
import { PostgresBlockRepository } from './blocks/block.repository.postgres';
import { InMemoryAdminReportRepository } from './admin-reports/report-review.repository.fake';
import { PostgresAdminReportRepository } from './admin-reports/report-review.repository.postgres';
import { PostgresReportRepository } from './reports/report.repository.postgres';
import { InMemorySupportRequestRepository } from './support-requests/support-request.repository.fake';
import { PostgresSupportRequestRepository } from './support-requests/support-request.repository.postgres';
import { InMemoryReportRepository } from './reports/report.repository.fake';
import { createDb, createSystemDb } from './db';
import { isBookingReference } from './payments/funding.service';
import { RefundDispatcher } from './cancellations/refund-dispatcher';
import { PayoutDispatcher } from './payouts/dispatcher';
import { createApiHandler } from './server';

// Local development entry. Wires the fakes. The bundled entry (index.ts) must never import this file.
const port = Number(process.env.PORT ?? 3001);
const { DATABASE_URL } = process.env;
const pin = process.env.DEV_SIGN_IN_PIN ?? '123456';

// Postgres when DATABASE_URL (the jeeker_app role) and SYSTEM_DATABASE_URL are set, else the in-memory fakes.
const systemDb = process.env.SYSTEM_DATABASE_URL
  ? createSystemDb(process.env.SYSTEM_DATABASE_URL)
  : undefined;
if (DATABASE_URL && !systemDb) throw new Error('SYSTEM_DATABASE_URL is required with DATABASE_URL.');
const db = DATABASE_URL && systemDb ? createDb(DATABASE_URL, systemDb) : undefined;

// The fake looks up its seeded account by phone, then reuses that ID for the session.
const fakeUsers = new InMemoryUserRepository([{
  id: '+27000000003',
  types: [],
  adminLevel: 'super_admin',
  idVerified: false,
  hasPayoutAccount: false,
  suspended: false,
  detailsComplete: true,
  firstName: 'Demo',
}]);
const fakeCategories = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Event setup', needs_review: false },
];
const fakeOfferings = new InMemoryOfferingRepository(fakeCategories);
const push = configuredPush() ?? new FakePushAdapter();
const devices = db && systemDb ? new PostgresDeviceRepository(db, systemDb) : new InMemoryDeviceRepository();
const webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
const emailProvider = process.env.EMAIL_PROVIDER || 'fake';
const emailAdapter = createEmailAdapter({ ...process.env, EMAIL_PROVIDER: emailProvider }, () => new FakeEmailAdapter());
const emailSecret = process.env.EMAIL_CODE_SECRET || (emailProvider === 'fake' ? randomBytes(32).toString('hex') : undefined);
const phoneSecret = emailSecret ?? randomBytes(32).toString('hex');
const emailCodes = createEmailCodes(emailAdapter, emailSecret, {
  fixedCode: emailProvider === 'fake' ? pin : undefined,
  publicUrl: process.env.APP_PUBLIC_URL || webOrigin,
});

const emailOutbox = createEmailOutbox(systemDb, emailAdapter, process.env.APP_PUBLIC_URL);
const onNotice = createNoticePush(devices, push, emailOutbox?.kick);
const fakeNotifications = new InMemoryNotificationRepository(onNotice, async ({ userId, kind }) =>
  (await fakeUsers.readSettings(userId)).notifications?.[kind] !== false);
const fakeBlocks = new InMemoryBlockRepository(fakeUsers);
const fakeCertificateRequirements = [
  { id: '50000000-0000-4000-8000-000000000070', categoryId: fakeCategories[0]!.id, name: 'Event safety certificate', isActive: true },
];
const fakeCertificates = new InMemoryCertificateRepository(fakeOfferings, fakeCertificateRequirements);
const fakeJobs = new InMemoryJobRepository(fakeCategories, undefined, fakeUsers, fakeOfferings.offerings, fakeNotifications, fakeBlocks, fakeCertificates);

const appReturn = appReturnBase(process.env.APP_RETURN_URL);
const devOrigin = `http://localhost:${port}`;
const paymentProvider = new FakePaymentProvider(
  process.env.DEV_PAYMENT_WEBHOOK_SECRET ?? randomUUID(),
  {
    checkoutBaseUrl: `${devOrigin}/dev/checkout`,
  },
);
const payouts = systemDb && new PayoutDispatcher(systemDb, paymentProvider, { mode: 'test' });
const refunds = systemDb && new RefundDispatcher(systemDb, paymentProvider, { mode: 'test' });
const fakeIdDocuments = new InMemoryIdDocumentRepository();
const fakeVerifications = new InMemoryAdminVerificationRepository(fakeIdDocuments, fakeUsers, fakeNotifications, fakeCertificates);
const fakeAdminJobs = new InMemoryAdminJobRepository(fakeJobs, fakeUsers, fakeNotifications);
const fakeAdminDisputes = new InMemoryAdminDisputeRepository(fakeUsers);
const fakeFailedPayments = new InMemoryFailedPaymentRepository(fakeUsers);
const fakeAdminUsers = new InMemoryAdminUserRepository(fakeUsers, { '+27000000003': { phone: '+27000000003', surname: 'Admin' } });
const fakeAdminCategories = new InMemoryAdminCategoryRepository(fakeUsers, fakeCategories, fakeCertificateRequirements);
const fakeReports = new InMemoryReportRepository(fakeUsers, fakeJobs);
const fakeAdminReports = new InMemoryAdminReportRepository(fakeReports, fakeUsers, fakeJobs);

const api = createApiHandler({
  google: createGoogleAdapter(process.env) ?? fakeGoogle(devOrigin),
  emailCodes,
  emailOutbox,
  signInAttemptSecret: phoneSecret,
  requireDurableSignInAttempts: Boolean(db),
  systemDb,
  tasksSecret: process.env.TASKS_SECRET,
  reconciliation: db
    ? systemDb && new PostgresReconciliationRepository(db, systemDb)
    : new InMemoryReconciliationRepository(new InMemoryLedgerRepository()),
  payouts,
  refunds,
  phoneCodes: createPhoneCodes({ ...fakePhoneAdapters(), ...createPhoneAdapters(process.env) }, phoneSecret, pin),
  storage: configuredStorage() ?? new FakeStorageAdapter(),
  accountErasureEnabled: !!db,
  push,
  // No AI provider is chosen yet. AI_PROVIDER=fake gives canned reasons; unset uses the rules.
  ai: process.env.AI_PROVIDER === 'fake' ? new FakeAiAdapter() : undefined,
  devices,
  payoutAccounts: db ? new PostgresPayoutAccountRepository(db) : new InMemoryPayoutAccountRepository(),
  adminOverview: db ? new PostgresAdminOverviewRepository(db) : new InMemoryAdminOverviewRepository(
    fakeJobs.jobs, [], async () => (await fakeVerifications.listPending('')).length, () => fakeAdminReports.countOpen(), () => fakeAdminDisputes.countOpen(),
  ),
  adminVerifications: db ? new PostgresAdminVerificationRepository(db, onNotice) : fakeVerifications,
  adminJobs: db ? new PostgresAdminJobRepository(db, onNotice) : fakeAdminJobs,
  adminReports: db ? new PostgresAdminReportRepository(db) : fakeAdminReports,
  adminDisputes: db ? new PostgresAdminDisputeRepository(db) : fakeAdminDisputes,
  failedPayments: db ? new PostgresFailedPaymentRepository(db) : fakeFailedPayments,
  adminAudit: db ? new PostgresAdminAuditRepository(db) : new InMemoryAdminAuditRepository(fakeUsers, {
    audit: () => [...fakeVerifications.audit, ...fakeAdminJobs.audit, ...fakeAdminReports.audit, ...fakeAdminCategories.audit, ...fakeAdminUsers.audit, ...fakeAdminDisputes.audit, ...fakeFailedPayments.audit],
    money: () => fakeAdminDisputes.money(),
  }),
  adminCategories: db ? new PostgresAdminCategoryRepository(db) : fakeAdminCategories,
  adminUsers: db ? new PostgresAdminUserRepository(db) : fakeAdminUsers,
  notifications: db ? new PostgresNotificationRepository(db) : fakeNotifications,
  users: db && systemDb ? new PostgresUserRepository(db, systemDb) : fakeUsers,
  certificates: db ? new PostgresCertificateRepository(db) : fakeCertificates,
  idDocuments: db ? new PostgresIdDocumentRepository(db) : fakeIdDocuments,
  jobs: db ? new PostgresJobRepository(db, onNotice) : fakeJobs,
  offerings: db ? new PostgresOfferingRepository(db) : fakeOfferings,
  blocks: db ? new PostgresBlockRepository(db) : fakeBlocks,
  supportRequests: db ? new PostgresSupportRequestRepository(db) : new InMemorySupportRequestRepository(),
  reports: db ? new PostgresReportRepository(db) : fakeReports,
  profiles: db
    ? new PostgresProfileRepository(db)
    : new InMemoryProfileRepository(fakeUsers, fakeOfferings.offerings),
  bookings: db && new PostgresBookingRepository(db, onNotice),
  earnings: db ? new PostgresEarningsRepository(db) : new InMemoryEarningsRepository(),
  payments: db ? new PostgresPaymentRepository(db) : new InMemoryPaymentRepository(),
  chats: db ? new PostgresChatRepository(db, onNotice) : new InMemoryChatRepository(fakeJobs, fakeUsers, fakeNotifications, fakeBlocks),
  paymentProvider,
  allowedOrigin: webOrigin,
  appReturnUrl: process.env.APP_RETURN_URL,
});

const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => entities[char]!);

const sendText = (response: ServerResponse, status: number, body: string) =>
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body);

function safeReturn(value: string) {
  const url = URL.parse(value);
  // The app deep link for a booking payment screen, under the configured base only.
  if (url && value.startsWith(`${appReturn}bookings/`) && !url.username && !url.password) return url.href;
  return url &&
    value.startsWith(webOrigin) &&
    url.origin === URL.parse(webOrigin)?.origin &&
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    !url.username &&
    !url.password
    ? url.href
    : null;
}

// Dev-only checkout. The signed webhook still owns all booking and ledger writes.
async function checkout(request: IncomingMessage, response: ServerResponse, url: URL) {
  response.setHeader('Cache-Control', 'no-store');
  const reference = url.pathname.slice('/dev/checkout/'.length).toLowerCase();
  if (!isBookingReference(reference)) return sendText(response, 404, 'Booking not found.');
  if (request.method === 'GET') {
    const actionUrl = escapeHtml(url.pathname);
    const returnUrl = escapeHtml(url.searchParams.get('return') ?? '');
    const forms = ['Pay', 'Decline']
      .map(
        (label) =>
          `<form action="${actionUrl}" method="post">
        <input type="hidden" name="return" value="${returnUrl}">
        <button name="action" value="${label.toLowerCase()}">${label}</button>
      </form>`,
      )
      .join('');
    return response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`
      <!doctype html><html lang="en"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Test checkout</title><h1>Test checkout</h1>
      <p>Booking ${escapeHtml(reference)}</p>${forms}</html>`);
  }
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST');
    return sendText(response, 405, 'Use GET or POST.');
  }
  if (!systemDb) return sendText(response, 503, 'Test checkout database is unavailable.');
  if (request.headers.origin && request.headers.origin !== devOrigin) {
    return sendText(response, 403, 'Open the local test checkout to continue.');
  }

  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > 8192) {
      response.setHeader('Connection', 'close');
      return sendText(response, 413, 'Test checkout form is too large.');
    }
    chunks.push(chunk);
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const action = form.get('action');
  if (action !== 'pay' && action !== 'decline')
    return sendText(response, 400, 'Choose Pay or Decline.');

  const booking = await systemDb.transaction(async (tx) => {
    const {
      rows: [row],
    } = await tx.query<{ price_cents: string; fee_cents: string; currency: string; expired: boolean | null }>(
      'select price_cents, fee_cents, currency, expires_at <= now() as expired from public.bookings where id = $1',
      [reference],
    );
    return row;
  });
  if (!booking) return sendText(response, 404, 'Booking not found.');
  if (action === 'pay' && (booking.expired || paymentProvider.isCheckoutExpired(reference)))
    return sendText(response, 409, 'The payment window has ended.');

  const event: ProviderEvent = {
    id: `dev-${action}-${reference}`,
    type: action === 'pay' ? 'CHARGE_SUCCEEDED' : 'CHARGE_FAILED',
    reference,
    amount: {
      cents: Number(booking.price_cents) + Number(booking.fee_cents),
      currency: booking.currency,
    },
  };
  const body = JSON.stringify(event);
  const webhook = await fetch(`${devOrigin}/v1/webhooks/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...paymentProvider.signMessage(Buffer.from(body)),
    },
    body,
  });
  if (!webhook.ok) return sendText(response, 502, 'Could not send the test payment.');

  const returnUrl = safeReturn(form.get('return') ?? '');
  if (returnUrl) return response.writeHead(303, { Location: returnUrl }).end();
  return sendText(response, 200, 'Payment sent. You can close this window.');
}

const server = createServer((request, response) => {
  const url = URL.parse(request.url ?? '', devOrigin);
  if (!url?.pathname.startsWith('/dev/checkout/')) return api(request, response);
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')) {
    return sendText(response, 404, 'Not found.');
  }
  void checkout(request, response, url).catch(() => {
    if (!response.destroyed) sendText(response, 500, 'Test checkout is unavailable.');
  });
}).listen(port, '127.0.0.1');
if (payouts && process.env.SYSTEM_DATABASE_URL) {
  server.once('close', payouts.start(process.env.SYSTEM_DATABASE_URL));
}
if (refunds && process.env.SYSTEM_DATABASE_URL) {
  server.once('close', refunds.start());
}
if (db) server.once('close', startAccountErasure(api.erasure));
if (emailOutbox) server.once('close', emailOutbox.start());
console.log(`Dev API on :${port} with fake sign-in and checkout`);
