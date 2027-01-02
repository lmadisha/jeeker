import { PhoneCodes } from './accounts/phone-codes';
import { fakePhoneAdapters } from './adapters/phone.fake';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { receiptNumber, type BookingStatus, type OpenJobsPage, type VerificationQueueResponse } from '@jeeker/shared';
import ts from 'typescript';
import { describe, expect, onTestFinished, test, vi } from 'vitest';

import { InMemoryUserRepository } from './accounts/user.repository.fake';
import type { UserAccount } from './accounts/user.repository';
import { FakeAuthAdapter } from './adapters/auth.fake';
import { FakeEmailAdapter } from './adapters/email.fake';
import { EmailCodes } from './email/codes';
import { FakeStorageAdapter } from './adapters/storage.fake';
import { InMemoryAdminAuditRepository } from './admin-audit/audit.repository.fake';
import { InMemoryAdminCategoryRepository } from './admin-categories/category.repository.fake';
import { InMemoryAdminDisputeRepository } from './admin-disputes/dispute.repository.fake';
import { InMemoryFailedPaymentRepository } from './admin-failed-payments/failed-payment.repository.fake';
import { InMemoryAdminJobRepository } from './admin-jobs/job-review.repository.fake';
import { InMemoryAdminOverviewRepository } from './admin-overview/overview.repository.fake';
import { InMemoryAdminReportRepository } from './admin-reports/report-review.repository.fake';
import { InMemoryAdminUserRepository } from './admin-users/user-admin.repository.fake';
import { InMemoryAdminVerificationRepository } from './admin-verifications/verification.repository.fake';
import { InMemoryBlockRepository } from './blocks/block.repository.fake';
import { InMemoryBookingRepository } from './bookings/booking.repository.fake';
import { InMemoryCancellationRepository } from './cancellations/cancellation.repository.fake';
import { InMemoryCertificateRepository } from './certificates/certificate.repository.fake';
import { InMemoryChatRepository } from './chat/chat.repository.fake';
import { DbError, type Tx } from './db';
import { EmailOutbox } from './email/outbox';
import { InMemoryDeviceRepository } from './devices/device.repository.fake';
import { InMemoryEarningsRepository, type FakeEarningsBooking } from './earnings/earnings.repository.fake';
import { InMemoryIdDocumentRepository } from './id-documents/id-document.repository.fake';
import { InMemoryJobRepository } from './jobs/job.repository.fake';
import { InMemoryLedgerRepository } from './ledger/ledger.repository.fake';
import { InMemoryNotificationRepository } from './notifications/notification.repository.fake';
import { InMemoryOfferingRepository } from './offerings/offering.repository.fake';
import { InMemoryPaymentRepository } from './payments/payment.repository.fake';
import { InMemoryPayoutAccountRepository } from './payout-accounts/payout-account.repository.fake';
import { InMemoryProfileRepository } from './profiles/profile.repository.fake';
import { InMemoryReconciliationRepository } from './reconciliation/reconciliation.repository.fake';
import { InMemoryReportRepository } from './reports/report.repository.fake';
import { InMemorySupportRequestRepository } from './support-requests/support-request.repository.fake';
import { createApiServer, type ApiServerOptions } from './server';
import { jpeg as image } from './testing/uploads';

const now = Date.parse('2030-01-01T08:00:00Z');
const start = '2030-01-15T08:00:00Z';
const date = new Date(now).toISOString();
const phone = '+12025550101';
const pin = '123456';
const deviceToken = 'ExpoPushToken[fixture]';
const point = '?lat=-33.92&lng=18.42';
const category = { id: randomUUID(), name: 'Gardening', needs_review: false };
const requirement = { id: randomUUID(), name: 'Safety certificate', categoryId: category.id, isActive: true };
const offeringInput = {
  rate_cents: 15000, currency: 'ZAR', base_location: { lat: -33.92, lng: 18.42 },
  max_distance_km: 25, availability: { days: ['mon'] },
} as const;
const jobInput = {
  category_id: category.id, title: 'Set out tables', description: 'Twenty tables for a school event.',
  starts_at: start, location: { lat: -33.92, lng: 18.42 }, address: '1 Fixture Road',
  price_cents: 25000, currency: 'ZAR', workers_needed: 2,
} as const;
const actorOptions = {
  visitor: { emailVerified: false }, suspended: { types: ['client'], suspended: true },
  client: { types: ['client'] }, otherClient: { types: ['client'] },
  clientL1: { types: ['client'], idVerified: false },
  worker: { types: ['worker'] }, otherWorker: { types: ['worker'] },
  workerL1: { types: ['worker'], idVerified: false },
  dualRole: { types: ['client', 'worker'] },
  staffTarget: {}, support: { adminLevel: 'support' }, moderator: { adminLevel: 'moderator' },
  finance: { adminLevel: 'finance' }, super: { adminLevel: 'super_admin' },
  probe: { types: ['client', 'worker'], adminLevel: 'super_admin' },
} as const satisfies Record<string, Partial<UserAccount>>;
type Actor = keyof typeof actorOptions;
const actorIds = Object.fromEntries(Object.keys(actorOptions).map((actor) => [actor, randomUUID()])) as Record<Actor, string>;

function accounts() {
  const users = new InMemoryUserRepository(Object.entries(actorOptions).map(([actor, options]) => ({
    id: actorIds[actor as Actor], types: [], idVerified: true, hasPayoutAccount: false,
    phone: actor === 'visitor' ? null : `fixture:${actor}`, emailVerified: true,
    adminLevel: null, suspended: false, detailsComplete: true, firstName: actor, ...options,
  })));
  return {
    users,
    auth: new FakeAuthAdapter({ ...actorIds }),
    phoneCodes: new PhoneCodes(fakePhoneAdapters(), 'fixture-key-for-authorization-tests', pin),
    emailCodes: new EmailCodes(new FakeEmailAdapter(() => {}), 'fixture-key-for-email-test-only-123', { fixedCode: pin }),
  };
}

async function fixture(bookingStatus?: BookingStatus) {
  const { users, auth, emailCodes, phoneCodes } = accounts();
  const storage = new FakeStorageAdapter();
  const ledger = new InMemoryLedgerRepository();
  const paymentProvider = new FakePaymentProvider(randomUUID());
  const tasksSecret = randomUUID();
  const notifications = new InMemoryNotificationRepository();
  const devices = new InMemoryDeviceRepository();
  const categories = [{ ...category }];
  const submissionRequirement = { ...requirement, id: randomUUID(), name: 'Submission certificate' };
  const requirements = [{ ...requirement }, submissionRequirement];
  const offerings = new InMemoryOfferingRepository(categories);
  const certificates = new InMemoryCertificateRepository(offerings, requirements);
  const documents = new InMemoryIdDocumentRepository();
  const jobs = new InMemoryJobRepository(categories, () => now, users);
  const client = actorIds.client;
  const worker = actorIds.worker;
  const posted = await jobs.create(client, { ...jobInput, status: 'open' });
  const held = await jobs.create(actorIds.otherClient, { ...jobInput, status: 'in_review' });
  const staffJob = await jobs.create(actorIds.moderator, { ...jobInput, status: 'in_review' });
  const openForApplication = await jobs.create(actorIds.otherClient, { ...jobInput, status: 'open' });
  const preview = { rate_cents: 15000, currency: 'ZAR', jobs_completed: 0, rating_avg: null } as const;
  jobs.seedOffering(worker, category.id, preview);
  const application = await jobs.apply(worker, posted.id, null);
  if (typeof application === 'string' || 'kind' in application) throw new Error(String(application));
  const bookingApplication = {
    applicationId: application.id, jobId: posted.id, clientId: client, workerId: worker, jobStatus: 'open',
    applicationStatus: 'pending', priceCents: 25000, currency: 'ZAR', startsAt: start,
  } as const;
  const bookings = new InMemoryBookingRepository([bookingApplication], users);
  let bookingId = posted.id;
  if (bookingStatus) {
    const hired = await bookings.hire(client, application.id);
    if (typeof hired === 'string') throw new Error(hired);
    bookingId = hired.id;
    const stored = bookings.bookings.get(bookingId)!;
    stored.booking.status = bookingStatus;
    if (bookingStatus === 'awaiting_payment') stored.booking.expires_at = new Date(now + 60_000).toISOString();
    else stored.booking.funded_at = date;
    if (bookingStatus === 'completed') stored.reviewWindowEndsAt = '2099-01-01T00:00:00Z';
  }
  const offering = { ...offeringInput, availability: { days: [...offeringInput.availability.days] } };
  await offerings.save(worker, category.id, offering);
  await offerings.save(actorIds.moderator, category.id, offering);
  const offeringId = (await offerings.findOfferingId(worker, category.id))!;
  const media = await offerings.addMedia(worker, offeringId, 'photo', async () => {
    await storage.put('fixture-media', image, 'image/jpeg');
    return 'fixture-media';
  });
  if (typeof media !== 'object') throw new Error(String(media));
  await devices.register(client, { token: deviceToken, platform: 'ios' }, null);
  await notifications.add({ userId: client, kind: 'application', path: '/jobs', params: { job_title: 'Fixture' } });
  const noticeId = notifications.rows[0]!.id;
  await documents.submit(worker, 'fixture-document', async () => {});
  await documents.submit(actorIds.moderator, 'fixture-self-review', async () => {});
  await certificates.submit(worker, requirement.id, 'fixture-certificate', async () => {});
  await certificates.submit(actorIds.moderator, requirement.id, 'fixture-self-certificate', async () => {});
  const documentId = documents.records.get(worker)!.id;
  const certificateId = certificates.certificates.get(`${worker}:${requirement.id}`)!.id!;
  const selfCertificateId = certificates.certificates.get(`${actorIds.moderator}:${requirement.id}`)!.id;
  const reports = new InMemoryReportRepository(users, jobs);
  const report = await reports.create(client, { targetType: 'user', targetId: worker, reason: 'harassment' });
  if (typeof report === 'string') throw new Error(report);
  const staffReport = await reports.create(actorIds.moderator, { targetType: 'user', targetId: worker, reason: 'harassment' });
  if (typeof staffReport === 'string') throw new Error(staffReport);
  const supportRequests = new InMemorySupportRequestRepository();
  const supportRequest = await supportRequests.create(client, 'fixture-support', { category: 'other', message: 'Fixture help' });
  const staffSupportRequest = await supportRequests.create(actorIds.support, 'fixture-staff-support', { category: 'other', message: 'Staff help' });
  if (typeof supportRequest === 'string' || typeof staffSupportRequest === 'string') throw new Error('support fixture');
  const dispute = {
    id: randomUUID(), createdAt: date, reason: 'Fixture dispute', raisedBy: client,
    proofKeys: [], evidenceKeys: [], messages: [], resolution: null,
    booking: {
      id: bookingId, title: jobInput.title, status: 'disputed' as const, startsAt: start, fundedAt: date,
      markedDoneAt: null, priceCents: 25000, feeCents: 3750, currency: 'ZAR',
      clientFirstName: 'Client', workerFirstName: 'Worker',
    },
    ledger: [{ id: randomUUID(), type: 'hold' as const, amountCents: 28750, currency: 'ZAR', createdAt: date }],
  };
  const selfDispute = { ...dispute, id: randomUUID() };
  const failedPayment = {
    kind: 'refund' as const, id: bookingId, bookingId, reference: bookingId, providerEventId: null, jobTitle: jobInput.title,
    amountCents: 28750, currency: 'ZAR', reason: null, attempts: 8, errorCode: 'refund_provider_error', failedAt: date,
  };
  const selfFailedPayment = { ...failedPayment, kind: 'payout' as const, id: randomUUID() };
  const payoutAccounts = new InMemoryPayoutAccountRepository();
  await payoutAccounts.save(actorIds.otherWorker, randomUUID());
  const blocks = new InMemoryBlockRepository(users);
  await blocks.set(actorIds.otherClient, worker, true);
  const paymentId = randomUUID();
  const dualRolePaymentId = randomUUID();
  const dualRoleEarningBookingId = randomUUID();
  const earning: FakeEarningsBooking = {
    workerId: worker, bookingId, jobTitle: jobInput.title, clientFirstName: 'Client',
    bookingStatus: 'funded', updatedAt: date, bookingFeeCents: 3750,
    entries: [{ type: 'hold', amountCents: 28750 }],
  };
  const payment = {
    id: paymentId, clientId: client, kind: 'charge', bookingId, jobTitle: jobInput.title,
    workerFirstName: 'Worker', amountCents: 28750, currency: 'ZAR', createdAt: date,
  } as const;
  const tx = {
    query: (async (sql: string) => {
      if (!sql.includes('public.release_booking(')) throw new Error('Unexpected system database call');
      return { rows: [{ outcome: 'released' }] };
    }) as Tx['query'],
  };
  const adminVerifications = new InMemoryAdminVerificationRepository(documents, users, notifications, certificates);
  const emailTx = {
    query: (async () => ({ rows: [], command: 'UPDATE', rowCount: 0, oid: 0, fields: [] })) as Tx['query'],
  };
  const emailOutbox = new EmailOutbox({ transaction: (run) => run(emailTx) }, { send: vi.fn() });
  vi.spyOn(emailOutbox, 'start').mockReturnValue(() => {});
  const options = {
    emailOutbox,
    users, auth, emailCodes, phoneCodes, storage, jobs, offerings, bookings, certificates, notifications, devices, reports, supportRequests,
    idDocuments: documents, paymentProvider, tasksSecret, now: () => now,
    systemDb: { transaction: (run) => run(tx) },
    cancellations: new InMemoryCancellationRepository(bookings, ledger),
    profiles: new InMemoryProfileRepository(users),
    chats: new InMemoryChatRepository(jobs, users),
    blocks,
    earnings: new InMemoryEarningsRepository([
      earning, { ...earning, workerId: actorIds.dualRole, bookingId: dualRoleEarningBookingId },
    ]),
    payments: new InMemoryPaymentRepository([
      payment, { ...payment, id: dualRolePaymentId, clientId: actorIds.dualRole, bookingId: randomUUID() },
    ]),
    payoutAccounts,
    reconciliation: new InMemoryReconciliationRepository(ledger),
    adminOverview: new InMemoryAdminOverviewRepository(),
    adminVerifications,
    adminJobs: new InMemoryAdminJobRepository(jobs, users, notifications),
    adminDisputes: new InMemoryAdminDisputeRepository(users, [
      { detail: dispute, partyIds: [client, worker] },
      { detail: selfDispute, partyIds: [actorIds.finance, worker] },
    ]),
    failedPayments: new InMemoryFailedPaymentRepository(users, [
      { payment: failedPayment, partyIds: [client, worker] },
      { payment: selfFailedPayment, partyIds: [actorIds.finance, worker] },
    ]),
    adminReports: new InMemoryAdminReportRepository(reports, users, jobs),
    adminAudit: new InMemoryAdminAuditRepository(users, { audit: () => [] }),
    adminUsers: new InMemoryAdminUserRepository(users),
    adminCategories: new InMemoryAdminCategoryRepository(users, categories, requirements),
  } satisfies ApiServerOptions;
  return {
    options, submissionRequirementId: submissionRequirement.id, mediaId: media.id, jobId: posted.id, heldId: held.id, openId: openForApplication.id,
    applicationId: application.id, bookingId, documentId, certificateId, paymentId, dualRolePaymentId, dualRoleEarningBookingId,
    reportId: report.report.id, supportRequestId: supportRequest.request.id, staffSupportRequestId: staffSupportRequest.request.id, staffReportId: staffReport.report.id, staffJobId: staffJob.id,
    disputeId: dispute.id, selfDisputeId: selfDispute.id, selfFailedPaymentId: selfFailedPayment.id, noticeId, selfCertificateId, selfDocumentId: documents.records.get(actorIds.moderator)!.id,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Requester = Awaited<ReturnType<typeof serve>>;

async function serve(options: ApiServerOptions) {
  const server = createApiServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const port = (server.address() as AddressInfo).port;
  return (method: string, path: string, token?: string, payload?: object | string, extraHeaders?: Record<string, string>) => {
    const headers: Record<string, string> = { 'Idempotency-Key': randomUUID(), ...extraHeaders };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload !== undefined) headers['Content-Type'] = payload === image ? 'image/jpeg' : 'application/json';
    const body = payload === image ? image : typeof payload === 'string' ? payload : JSON.stringify(payload);
    return fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body });
  };
}

type ScopeExemption = `n/a: ${string}`;

interface EndpointCase {
  endpoint: string;
  actor: Actor;
  // Every signed-in account can read its own profile summary and remove its own device.
  denied?: Actor | 'unverified';
  path?: (f: Fixture) => string;
  payload?: object | ((f: Fixture) => object);
  status?: number;
  booking?: BookingStatus;
  afterStart?: boolean;
  checkBeforeLookup?: (f: Fixture) => { mock: { calls: unknown[] } };
  foreign?: { actor: Actor; status: number; path?: (f: Fixture) => string } | ScopeExemption;
  scoped?: (request: Requester, f: Fixture) => Promise<void>;
  deniedBody?: object;
}

const accountsAndDevices: EndpointCase[] = [
  { endpoint: 'GET /v1/me', actor: 'visitor', scoped: async (request) => {
    const changed = await request('PATCH', '/v1/me', 'visitor', { settings: { notifications: { message: false } } });
    await assertStatus(changed, 200, 'visitor sets own message preference');
    await assertJson(await request('GET', '/v1/me', 'visitor'), {
      id: actorIds.visitor, settings: { notifications: { message: false } },
    });
    await assertJson(await request('GET', '/v1/me', 'otherClient'), {
      id: actorIds.otherClient, settings: { notifications: { message: true } },
    });
  } },
  { endpoint: 'PATCH /v1/me', actor: 'visitor', denied: 'support',
    payload: { first_name: 'Alex', surname: 'Fixture', date_of_birth: '2000-01-01' },
    scoped: async (request) => {
      const settings = { settings: { notifications: { message: false } } };
      await assertStatus(await request('PATCH', '/v1/me', 'support', settings), 403, 'staff-only settings write');
      await assertStatus(await request('PATCH', '/v1/me', 'suspended', settings), 403, 'suspended settings write');
      await assertJson(await request('PATCH', '/v1/me', 'visitor', settings), {
        id: actorIds.visitor, settings: { notifications: { message: false } },
      });
      await assertJson(await request('GET', '/v1/me', 'otherClient'), {
        id: actorIds.otherClient, settings: { notifications: { message: true } },
      });
    } },
  { endpoint: 'POST /v1/me/email', actor: 'visitor', denied: 'support',
    payload: { email: 'fixture@example.net', user_id: actorIds.otherClient },
    foreign: 'n/a: saving email targets the session account' },
  { endpoint: 'POST /v1/me/email/verify', actor: 'visitor', denied: 'support', payload: { pin },
    scoped: async (request) => {
      await assertJson(await request('POST', '/v1/me/email', 'visitor', { email: 'fixture@example.net' }), {
        id: actorIds.visitor, email_verified: false,
      });
      await assertJson(await request('GET', '/v1/me', 'otherClient'), { email: null });
    } },
  { endpoint: 'POST /v1/me/phone', actor: 'visitor', denied: 'suspended', status: 202,
    payload: { phone, user_id: actorIds.otherClient },
    foreign: 'n/a: requesting a phone PIN targets the session account' },
  { endpoint: 'POST /v1/me/phone/verify', actor: 'visitor', denied: 'suspended',
    payload: { phone, pin, user_id: actorIds.otherClient },
    foreign: 'n/a: verification writes to the session account',
    scoped: async (request) => {
      await assertStatus(await request('POST', '/v1/me/phone', 'visitor', { phone }), 202, 'request phone PIN');
    } },
  { endpoint: 'POST /v1/me/social', actor: 'visitor', denied: 'support', status: 503,
    payload: { ticket: 'fixture', verifier: 'fixture', user_id: actorIds.otherClient },
    foreign: 'n/a: Google is added to the session account' },
  { endpoint: 'DELETE /v1/me/social/google', actor: 'visitor', denied: 'support', status: 204,
    foreign: 'n/a: Google is removed from the session account' },
  { endpoint: 'POST /v1/me/delete', actor: 'visitor', denied: 'support', status: 422, payload: { confirm: false },
    scoped: async (request) => {
      await assertStatus(await request('POST', '/v1/auth/pin', undefined, { phone }), 202, 'request phone PIN');
      const session = await request('POST', '/v1/auth/session', undefined, { phone, pin });
      const { token } = await session.json() as { token: string };
      await assertJson(await request('POST', '/v1/me/delete', token, { confirm: true, user_id: actorIds.otherClient }), { deleted: true });
      await assertStatus(await request('GET', '/v1/me', token), 401, 'erased caller');
      await assertStatus(await request('GET', '/v1/me', 'otherClient'), 200, 'other account remains active');
    } },
  { endpoint: 'POST /v1/me/roles', actor: 'visitor', denied: 'support', payload: { types: ['client'] },
    foreign: 'n/a: role selection targets the session account' },
  { endpoint: 'PUT /v1/me/photo', actor: 'visitor', denied: 'support', payload: image,
    foreign: 'n/a: photo upload targets the session account' },
  { endpoint: 'GET /v1/me/id-document', actor: 'worker', denied: 'support', scoped: async (request) => {
    await assertJson(await request('GET', '/v1/me/id-document', 'worker'), { idDocument: { status: 'pending' } });
    await assertJson(await request('GET', '/v1/me/id-document', 'otherWorker'), { idDocument: null });
  } },
  { endpoint: 'PUT /v1/me/id-document', actor: 'workerL1', denied: 'support', status: 201, payload: image,
    foreign: 'n/a: document submission targets the session account' },
  { endpoint: 'PUT /v1/me/devices', actor: 'client', denied: 'suspended', status: 204,
    payload: { token: 'ExpoPushToken[new-fixture]', platform: 'ios' },
    foreign: 'n/a: device registration uses the session account and supplied token' },
  { endpoint: 'DELETE /v1/me/devices/{token}', actor: 'client', status: 204, path: () => `/v1/me/devices/${deviceToken}`,
    scoped: async (request, f) => {
      const result = await request('DELETE', `/v1/me/devices/${deviceToken}`, 'otherClient');
      expect(result.status).toBe(204);
      expect(await f.options.devices.list(actorIds.client)).toEqual([deviceToken]);
    } },
  { endpoint: 'POST /v1/me/devices/test', actor: 'client', denied: 'suspended', scoped: async (request) => {
    await assertJson(await request('POST', '/v1/me/devices/test', 'otherClient'), { sent: 0 });
  } },
  { endpoint: 'GET /v1/notifications', actor: 'client', denied: 'suspended', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/notifications', 'client'), { notifications: [{ id: f.noticeId }], unread: 1 });
    await assertJson(await request('GET', '/v1/notifications', 'otherClient'), { notifications: [], unread: 0 });
  } },
  { endpoint: 'POST /v1/notifications/read', actor: 'client', denied: 'suspended', status: 204,
    payload: (f) => ({ ids: [f.noticeId] }), scoped: async (request, f) => {
      const result = await request('POST', '/v1/notifications/read', 'otherClient', { ids: [f.noticeId] });
      expect(result.status).toBe(204);
      expect(f.options.notifications.rows[0]?.read_at).toBeNull();
    } },
  ...['GET', 'PUT', 'DELETE'].map((method): EndpointCase => ({
    endpoint: `${method} /v1/blocks/{userId}`, actor: 'client', denied: 'suspended',
    path: () => `/v1/blocks/${actorIds.worker}`,
    scoped: async (request, f) => {
      const url = `/v1/blocks/${actorIds.worker}`;
      if (method === 'GET') {
        await assertJson(await request(method, url, 'otherClient'), { blocked: true });
        await assertJson(await request(method, url, 'client'), { blocked: false });
      } else {
        await assertStatus(await request(method, url, 'support'), 200, 'separate block list');
        expect(await f.options.blocks.get(actorIds.otherClient, actorIds.worker)).toBe(true);
      }
    },
  })),
  { endpoint: 'POST /v1/reports', actor: 'client', denied: 'suspended', status: 201,
    payload: { targetType: 'user', targetId: actorIds.otherWorker, reason: 'harassment' },
    foreign: 'n/a: creates a report as the caller about the supplied target' },
];

const support: EndpointCase[] = [
  { endpoint: 'POST /v1/support-requests', actor: 'client', denied: 'suspended', status: 201,
    payload: { category: 'other', message: 'Please help' },
    foreign: 'n/a: creates a request owned by the caller' },
  { endpoint: 'GET /v1/support-requests/mine', actor: 'client', denied: 'suspended', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/support-requests/mine', 'client'), { requests: [{ id: f.supportRequestId }] });
    await assertJson(await request('GET', '/v1/support-requests/mine', 'worker'), { requests: [] });
  } },
  { endpoint: 'GET /v1/admin/support-requests', actor: 'support', denied: 'finance',
    foreign: 'n/a: staff-wide support queue' },
  { endpoint: 'POST /v1/admin/support-requests/{id}/close', actor: 'support', denied: 'finance',
    path: (f) => `/v1/admin/support-requests/${f.supportRequestId}/close`, payload: {},
    foreign: { actor: 'support', status: 403, path: (f) => `/v1/admin/support-requests/${f.staffSupportRequestId}/close` } },
];

const jobsAndProfiles: EndpointCase[] = [
  { endpoint: 'GET /v1/categories', actor: 'visitor', denied: 'suspended',
    foreign: 'n/a: shared category catalogue' },
  { endpoint: 'POST /v1/jobs', actor: 'client', denied: 'clientL1', status: 201, payload: jobInput,
    foreign: 'n/a: creates a job owned by the session account' },
  { endpoint: 'GET /v1/jobs', actor: 'client', denied: 'clientL1', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/jobs', 'client'), { jobs: [{ id: f.jobId }] });
    await assertJson(await request('GET', '/v1/jobs', 'otherClient'), {
      jobs: expect.not.arrayContaining([expect.objectContaining({ id: f.jobId })]),
    });
  } },
  { endpoint: 'GET /v1/jobs/open', actor: 'workerL1', denied: 'client', path: () => '/v1/jobs/open' + point,
    scoped: async (request, f) => {
      const response = await request('GET', '/v1/jobs/open' + point, 'workerL1');
      expect(response.status).toBe(200);
      const { jobs } = await response.json() as OpenJobsPage;
      expect(jobs).toContainEqual(expect.objectContaining({ id: f.openId }));
      expect(jobs).not.toContainEqual(expect.objectContaining({ id: f.heldId }));
    } },
  { endpoint: 'GET /v1/jobs/open/{id}', actor: 'workerL1', denied: 'client',
    path: (f) => `/v1/jobs/open/${f.openId}${point}`,
    foreign: { actor: 'otherWorker', status: 404, path: (f) => `/v1/jobs/open/${f.heldId}${point}` } },
  { endpoint: 'GET /v1/jobs/{id}', actor: 'client', denied: 'clientL1', path: (f) => `/v1/jobs/${f.jobId}`,
    foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'PATCH /v1/jobs/{id}', actor: 'client', denied: 'clientL1', path: (f) => `/v1/jobs/${f.jobId}`,
    payload: { title: 'New title' }, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/jobs/{id}/cancel', actor: 'client', denied: 'clientL1', path: (f) => `/v1/jobs/${f.jobId}/cancel`,
    foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/jobs/{id}/applications', actor: 'worker', denied: 'workerL1', status: 201,
    path: (f) => `/v1/jobs/${f.openId}/applications`, payload: {},
    foreign: { actor: 'worker', status: 409, path: (f) => `/v1/jobs/${f.heldId}/applications` } },
  { endpoint: 'POST /v1/jobs/{id}/draft-note', actor: 'worker', denied: 'workerL1',
    path: (f) => `/v1/jobs/${f.openId}/draft-note`,
    foreign: { actor: 'worker', status: 409, path: (f) => `/v1/jobs/${f.heldId}/draft-note` } },
  { endpoint: 'GET /v1/applications/mine', actor: 'worker', denied: 'client', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/applications/mine', 'worker'), { applications: [{ id: f.applicationId }] });
    await assertJson(await request('GET', '/v1/applications/mine', 'otherWorker'), { applications: [] });
  } },
  { endpoint: 'POST /v1/applications/{id}/withdraw', actor: 'worker', denied: 'workerL1',
    path: (f) => `/v1/applications/${f.applicationId}/withdraw`, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'GET /v1/workers/{id}/profile', actor: 'client', denied: 'suspended',
    path: () => `/v1/workers/${actorIds.worker}/profile`,
    foreign: 'n/a: profile is shared with eligible signed-in users' },
  { endpoint: 'GET /v1/jobs/{id}/applicants', actor: 'client', denied: 'clientL1',
    path: (f) => `/v1/jobs/${f.jobId}/applicants`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/applications/{id}/shortlist', actor: 'client', denied: 'clientL1', payload: { shortlisted: true },
    path: (f) => `/v1/applications/${f.applicationId}/shortlist`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/applications/{id}/reject', actor: 'client', denied: 'clientL1',
    path: (f) => `/v1/applications/${f.applicationId}/reject`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'GET /v1/me/offerings', actor: 'worker', denied: 'client', scoped: async (request) => {
    await assertJson(await request('GET', '/v1/me/offerings', 'worker'), { offerings: [{ category_id: category.id }] });
    await assertJson(await request('GET', '/v1/me/offerings', 'otherWorker'), { offerings: [] });
  } },
  { endpoint: 'PUT /v1/me/offerings/{categoryId}', actor: 'otherWorker', denied: 'client', status: 201, payload: offeringInput,
    path: () => `/v1/me/offerings/${category.id}`,
    foreign: 'n/a: upserts the session worker’s offering in a shared category' },
  { endpoint: 'POST /v1/me/offerings/{categoryId}/media', actor: 'worker', denied: 'client', status: 201, payload: image,
    path: () => `/v1/me/offerings/${category.id}/media`, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'DELETE /v1/me/offerings/{categoryId}/media/{mediaId}', actor: 'worker', denied: 'client', status: 204,
    path: (f) => `/v1/me/offerings/${category.id}/media/${f.mediaId}`, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'GET /v1/me/certificates', actor: 'worker', denied: 'client', scoped: async (request) => {
    await assertJson(await request('GET', '/v1/me/certificates', 'worker'), {
      requirements: expect.arrayContaining([expect.objectContaining({ id: requirement.id, certificate: expect.objectContaining({ status: 'pending' }) })]),
    });
    await assertJson(await request('GET', '/v1/me/certificates', 'otherWorker'), { requirements: [] });
  } },
  { endpoint: 'PUT /v1/me/certificates/{requirementId}', actor: 'worker', denied: 'client', status: 201, payload: image,
    path: (f) => `/v1/me/certificates/${f.submissionRequirementId}`, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'GET /v1/recommendations/jobs', actor: 'workerL1', denied: 'client', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/recommendations/jobs', 'worker'), { jobs: [{ id: f.openId }] });
    await assertJson(await request('GET', '/v1/recommendations/jobs', 'otherWorker'), { jobs: [] });
  } },
];

const roleDenial = {
  error: {
    code: 'permission_denied', message: 'Your account may not do this.',
    details: { permission: 'bookings.view', level_required: 2 },
  },
};

const bookingsAndMoney: EndpointCase[] = [
  { endpoint: 'POST /v1/applications/{id}/hire', actor: 'client', denied: 'clientL1', status: 201,
    path: (f) => `/v1/applications/${f.applicationId}/hire`, foreign: { actor: 'otherClient', status: 403 } },
  { endpoint: 'POST /v1/bookings/{id}/checkout', actor: 'client', denied: 'clientL1', booking: 'awaiting_payment',
    path: (f) => `/v1/bookings/${f.bookingId}/checkout`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'GET /v1/bookings', actor: 'client', denied: 'clientL1', booking: 'funded', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/bookings', 'client'), { bookings: [{ id: f.bookingId }] });
    await assertJson(await request('GET', '/v1/bookings', 'otherClient'), { bookings: [] });
  } },
  { endpoint: 'GET /v1/bookings/{id}', actor: 'client', denied: 'unverified', booking: 'funded',
    path: (f) => `/v1/bookings/${f.bookingId}`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'GET /v1/bookings/{id}/cancellation-quote', actor: 'client', denied: 'unverified', booking: 'funded',
    path: (f) => `/v1/bookings/${f.bookingId}/cancellation-quote`,
    checkBeforeLookup: (f) => vi.spyOn(f.options.bookings, 'findCancellation'), foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/cancel', actor: 'worker', denied: 'workerL1', booking: 'funded',
    path: (f) => `/v1/bookings/${f.bookingId}/cancel`, payload: { refund_cents: 28750 },
    foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/proof-photos', actor: 'worker', denied: 'workerL1', booking: 'funded', status: 201,
    path: (f) => `/v1/bookings/${f.bookingId}/proof-photos`, payload: image, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/mark-done', actor: 'worker', denied: 'workerL1', booking: 'funded', afterStart: true,
    path: (f) => `/v1/bookings/${f.bookingId}/mark-done`, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/confirm', actor: 'client', denied: 'clientL1', booking: 'marked_done',
    path: (f) => `/v1/bookings/${f.bookingId}/confirm`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/dispute', actor: 'client', denied: 'unverified', booking: 'funded', status: 201,
    path: (f) => `/v1/bookings/${f.bookingId}/dispute`, payload: { reason: 'The work is incomplete.' },
    foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/dispute-photos', actor: 'worker', denied: 'unverified', booking: 'funded', status: 201,
    path: (f) => `/v1/bookings/${f.bookingId}/dispute-photos`, payload: image, foreign: { actor: 'otherWorker', status: 404 } },
  { endpoint: 'POST /v1/bookings/{id}/review', actor: 'client', denied: 'unverified', booking: 'completed', status: 201,
    path: (f) => `/v1/bookings/${f.bookingId}/review`, payload: { stars: 5 }, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'GET /v1/me/earnings', actor: 'worker', denied: 'client', deniedBody: roleDenial, scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/me/earnings', 'worker'), { bookings: [{ booking_id: f.bookingId }] });
    await assertJson(await request('GET', '/v1/me/earnings', 'otherWorker'), { bookings: [], paid_cents: 0, on_its_way_cents: 0, held_cents: 0 });
  } },
  { endpoint: 'GET /v1/me/payments', actor: 'client', denied: 'worker', deniedBody: roleDenial, scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/me/payments', 'client'), { payments: [{ id: f.paymentId }] });
    await assertJson(await request('GET', '/v1/me/payments', 'otherClient'), { payments: [] });
  } },
  { endpoint: 'GET /v1/me/payments/{id}/receipt', actor: 'client', denied: 'worker', deniedBody: roleDenial,
    path: (f) => `/v1/me/payments/${f.paymentId}/receipt`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/me/payout-account', actor: 'worker', denied: 'workerL1',
    payload: { accountHolder: 'Fixture User', bankCode: '000', accountNumber: '000000', accountType: 'savings' },
    foreign: 'n/a: payout setup targets the session worker' },
  { endpoint: 'GET /v1/me/payout-account', actor: 'otherWorker', denied: 'client', scoped: async (request) => {
    await assertJson(await request('GET', '/v1/me/payout-account', 'otherWorker'), { exists: true });
    await assertJson(await request('GET', '/v1/me/payout-account', 'worker'), { exists: false, updatedAt: null });
  } },
  { endpoint: 'GET /v1/threads', actor: 'client', denied: 'clientL1', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/threads', 'client'), { threads: [{ application_id: f.applicationId }] });
    await assertJson(await request('GET', '/v1/threads', 'otherClient'), { threads: [] });
  } },
  { endpoint: 'GET /v1/threads/{applicationId}/messages', actor: 'client', denied: 'clientL1',
    path: (f) => `/v1/threads/${f.applicationId}/messages`, foreign: { actor: 'otherClient', status: 404 } },
  { endpoint: 'POST /v1/threads/{applicationId}/messages', actor: 'worker', denied: 'workerL1', status: 201,
    path: (f) => `/v1/threads/${f.applicationId}/messages`, payload: { body: 'Fixture message' },
    foreign: { actor: 'otherWorker', status: 404 } },
];

const staff: EndpointCase[] = [
  { endpoint: 'GET /v1/admin/overview', actor: 'support', denied: 'client',
    foreign: 'n/a: platform-wide staff aggregates' },
  { endpoint: 'GET /v1/admin/reconciliation/latest', actor: 'finance', denied: 'moderator',
    foreign: 'n/a: platform-wide finance snapshot' },
  { endpoint: 'GET /v1/admin/verifications', actor: 'moderator', denied: 'finance', scoped: async (request, f) => {
    const response = await request('GET', '/v1/admin/verifications', 'moderator');
    expect(response.status).toBe(200);
    const { verifications } = await response.json() as VerificationQueueResponse;
    expect(verifications).toHaveLength(2);
    expect(verifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: f.documentId }), expect.objectContaining({ id: f.certificateId }),
    ]));
    await assertStatus(await request('GET', '/v1/admin/verifications/unregistered', 'moderator'), 404, 'unknown route');
  } },
  ...['verifications', 'certificates'].flatMap((route): EndpointCase[] => {
    const document = (f: Fixture) => route === 'verifications' ? f.documentId : f.certificateId;
    const endpoints: EndpointCase[] = [
      { endpoint: `GET /v1/admin/${route}/{id}/image`, actor: 'moderator', denied: 'support',
        path: (f) => `/v1/admin/${route}/${document(f)}/image` },
      { endpoint: `POST /v1/admin/${route}/{id}/decision`, actor: 'moderator', denied: 'support',
        path: (f) => `/v1/admin/${route}/${document(f)}/decision`, payload: { decision: 'approve' } },
    ];
    const ownDocument = (f: Fixture) => route === 'verifications' ? f.selfDocumentId : f.selfCertificateId;
    return endpoints.map((endpoint) => ({
      ...endpoint, foreign: { actor: 'moderator', status: 403,
        path: (f) => endpoint.path!(f).replace(String(document(f)), String(ownDocument(f))) },
    }));
  }),
  { endpoint: 'GET /v1/admin/jobs/in-review', actor: 'moderator', denied: 'support', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/admin/jobs/in-review', 'moderator'), { jobs: [{ id: f.heldId }] });
  } },
  { endpoint: 'GET /v1/admin/jobs/{id}', actor: 'moderator', denied: 'support',
    path: (f) => `/v1/admin/jobs/${f.heldId}`,
    foreign: { actor: 'moderator', status: 403, path: (f) => `/v1/admin/jobs/${f.staffJobId}` } },
  { endpoint: 'POST /v1/admin/jobs/{id}/decision', actor: 'moderator', denied: 'support',
    path: (f) => `/v1/admin/jobs/${f.heldId}/decision`, payload: { decision: 'release' },
    foreign: { actor: 'moderator', status: 403, path: (f) => `/v1/admin/jobs/${f.staffJobId}/decision` } },
  { endpoint: 'GET /v1/admin/disputes', actor: 'finance', denied: 'moderator', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/admin/disputes', 'finance'), { disputes: [{ id: f.disputeId }] });
  } },
  { endpoint: 'GET /v1/admin/disputes/{id}', actor: 'finance', denied: 'moderator',
    path: (f) => `/v1/admin/disputes/${f.disputeId}`,
    foreign: { actor: 'finance', status: 403, path: (f) => `/v1/admin/disputes/${f.selfDisputeId}` } },
  { endpoint: 'POST /v1/admin/disputes/{id}/resolve', actor: 'finance', denied: 'moderator',
    path: (f) => `/v1/admin/disputes/${f.disputeId}/resolve`, payload: { decision: 'refund' },
    foreign: { actor: 'finance', status: 403, path: (f) => `/v1/admin/disputes/${f.selfDisputeId}/resolve` } },
  { endpoint: 'GET /v1/admin/failed-payments', actor: 'finance', denied: 'moderator', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/admin/failed-payments', 'finance'), { payments: [{ id: f.bookingId }] });
  } },
  { endpoint: 'POST /v1/admin/failed-payments/{kind}/{id}/retry', actor: 'finance', denied: 'moderator',
    path: (f) => `/v1/admin/failed-payments/refund/${f.bookingId}/retry`,
    foreign: { actor: 'finance', status: 403, path: (f) => `/v1/admin/failed-payments/payout/${f.selfFailedPaymentId}/retry` } },
  { endpoint: 'GET /v1/admin/users', actor: 'support', denied: 'client', path: () => '/v1/admin/users?q=client',
    foreign: 'n/a: staff-wide user search' },
  { endpoint: 'GET /v1/admin/users/{id}', actor: 'support', denied: 'client', path: () => `/v1/admin/users/${actorIds.client}`,
    foreign: 'n/a: staff may inspect accounts across owners' },
  { endpoint: 'POST /v1/admin/users/{id}/suspend', actor: 'moderator', denied: 'support',
    path: () => `/v1/admin/users/${actorIds.client}/suspend`, payload: { suspend: true },
    foreign: { actor: 'moderator', status: 403, path: () => `/v1/admin/users/${actorIds.finance}/suspend` } },
  { endpoint: 'PUT /v1/admin/users/{id}/admin-level', actor: 'super', denied: 'finance',
    path: () => `/v1/admin/users/${actorIds.staffTarget}/admin-level`, payload: { level: 'support' },
    foreign: { actor: 'super', status: 403, path: () => `/v1/admin/users/${actorIds.super}/admin-level` } },
  { endpoint: 'GET /v1/admin/reports', actor: 'moderator', denied: 'support', scoped: async (request, f) => {
    await assertJson(await request('GET', '/v1/admin/reports', 'moderator'), { reports: [{ id: f.reportId }] });
  } },
  { endpoint: 'POST /v1/admin/reports/{id}/decision', actor: 'moderator', denied: 'support',
    path: (f) => `/v1/admin/reports/${f.reportId}/decision`, payload: { decision: 'dismiss' },
    foreign: { actor: 'moderator', status: 403, path: (f) => `/v1/admin/reports/${f.staffReportId}/decision` } },
  { endpoint: 'GET /v1/admin/audit-log', actor: 'super', denied: 'finance',
    foreign: 'n/a: platform-wide audit log' },
  { endpoint: 'GET /v1/admin/staff', actor: 'super', denied: 'finance',
    foreign: 'n/a: platform-wide staff directory' },
  { endpoint: 'GET /v1/admin/categories', actor: 'super', denied: 'moderator',
    foreign: 'n/a: platform-wide staff catalogue' },
  { endpoint: 'POST /v1/admin/categories', actor: 'super', denied: 'moderator', status: 201,
    payload: { name: 'Painting', needsReview: true, isActive: true },
    foreign: 'n/a: creates a shared catalogue entry' },
  { endpoint: 'PUT /v1/admin/categories/{id}', actor: 'super', denied: 'moderator',
    path: () => `/v1/admin/categories/${category.id}`, payload: { name: 'Gardening', needsReview: true, isActive: true },
    foreign: 'n/a: catalogue entries have no account owners' },
  { endpoint: 'POST /v1/admin/categories/{id}/requirements', actor: 'super', denied: 'moderator', status: 201,
    path: () => `/v1/admin/categories/${category.id}/requirements`, payload: { name: 'Other certificate', isActive: true },
    foreign: 'n/a: creates a shared category requirement' },
  { endpoint: 'PUT /v1/admin/categories/{id}/requirements/{requirementId}', actor: 'super', denied: 'moderator',
    path: () => `/v1/admin/categories/${category.id}/requirements/${requirement.id}`,
    payload: { name: 'Safety certificate', isActive: false },
    foreign: 'n/a: category requirements have no account owners' },
];

const groups = { accountsAndDevices, support, jobsAndProfiles, bookingsAndMoney, staff };

async function assertStatus(response: Response, status: number, label: string) {
  const body = await response.text();
  expect(response.status, `${label} — ${body}`).toBe(status);
}

async function assertJson(response: Response, expected: object) {
  expect(response.status, response.url).toBe(200);
  expect(await response.json()).toMatchObject(expected);
}

describe('earnings and payments for a user with both roles', () => {
  test.each([
    { endpoint: '/v1/me/earnings', path: () => '/v1/me/earnings',
      expected: (f: Fixture) => ({ bookings: [{ booking_id: f.dualRoleEarningBookingId }] }) },
    { endpoint: '/v1/me/payments', path: () => '/v1/me/payments',
      expected: (f: Fixture) => ({ payments: [{ id: f.dualRolePaymentId }] }) },
    { endpoint: '/v1/me/payments/{id}/receipt', path: (f: Fixture) => `/v1/me/payments/${f.dualRolePaymentId}/receipt`,
      expected: (f: Fixture) => ({ receipt: { receiptNumber: receiptNumber(f.dualRolePaymentId) } }) },
  ])('$endpoint returns their own record', async ({ path, expected }) => {
    const f = await fixture();
    const request = await serve(f.options);
    await assertJson(await request('GET', path(f), 'dualRole'), expected(f));
  });
});

for (const [group, cases] of Object.entries(groups)) {
  describe(group, () => {
    test.each(cases)('$endpoint', async ({ endpoint, actor, denied, path, payload, status = 200, booking, afterStart, foreign, scoped, checkBeforeLookup, deniedBody }) => {
      const f = await fixture(booking);
      const request = await serve(afterStart ? { ...f.options, now: () => Date.parse(start) } : f.options);
      const [method, template] = endpoint.split(' ') as [string, string];
      const url = path?.(f) ?? template;
      const templatePattern = new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`);
      expect(url.split('?')[0]).toMatch(templatePattern);
      const body = typeof payload === 'function' ? payload(f) : payload;
      const lookup = checkBeforeLookup?.(f);
      await assertStatus(await request(method, url, undefined, body), 401, 'anonymous');
      if (denied === 'unverified') {
        // Keep the caller on the record while changing only the permission level.
        const user = f.options.users.users.find(({ id }) => id === actorIds[actor])!;
        user.idVerified = false;
        await assertStatus(await request(method, url, actor, body), 403, 'unverified party');
        user.idVerified = true;
      } else if (denied) {
        const response = await request(method, url, denied, body);
        if (deniedBody) {
          expect(response.status, denied).toBe(403);
          expect(await response.json()).toEqual(deniedBody);
        } else {
          await assertStatus(response, 403, denied);
        }
      }
      if (lookup) expect(lookup.mock.calls).toHaveLength(0);
      if (foreign && typeof foreign !== 'string') {
        await assertStatus(await request(method, foreign.path?.(f) ?? url, foreign.actor, body), foreign.status, 'record scope');
      }
      await scoped?.(request, f);
      await assertStatus(await request(method, url, actor, body), status, 'allowed');
    });
  });
}

const publicEndpoints = [
  { endpoint: 'GET /health', status: 200,
    foreign: 'n/a: public health response has no account records' },
  { endpoint: 'POST /v1/auth/pin', status: 202, payload: { phone },
    foreign: 'n/a: public sign-in initiation uses the supplied phone' },
  { endpoint: 'POST /v1/auth/session', status: 200, payload: { phone, pin },
    foreign: 'n/a: public session exchange uses the supplied PIN' },
  { endpoint: 'GET /v1/auth/social', status: 200,
    foreign: 'n/a: only says which providers are offered' },
  { endpoint: 'POST /v1/auth/social/google/start', status: 503,
    foreign: 'n/a: starts a sign-in without reading an account' },
  { endpoint: 'GET /v1/auth/social/google/callback', status: 503,
    foreign: 'n/a: checks the state and Google’s code' },
  { endpoint: 'POST /v1/auth/social/session', status: 503,
    foreign: 'n/a: the account comes from the encrypted ticket' },
  { endpoint: 'GET /v1/auth/social/google/nonce', status: 503,
    foreign: 'n/a: starts a sign-in without reading an account' },
  { endpoint: 'POST /v1/auth/social/google/token', status: 503,
    foreign: 'n/a: checks Google’s answer without reading an account' },
] satisfies { endpoint: string; status: number; payload?: object; foreign: ScopeExemption }[];
const serviceEndpoints = [
  { endpoint: 'POST /v1/tasks/email-outbox', rejected: 401,
    foreign: 'n/a: scheduler credential grants system scope' },
  { endpoint: 'POST /v1/tasks/reconcile', rejected: 401,
    foreign: 'n/a: scheduler credential grants system scope' },
  { endpoint: 'POST /v1/webhooks/payments', rejected: 400,
    foreign: 'n/a: provider signature grants service access' },
] satisfies { endpoint: string; rejected: number; foreign: ScopeExemption }[];

describe('public and service', () => {
  test.each(publicEndpoints)('$endpoint allows anonymous requests', async ({ endpoint, status, payload }) => {
    const request = await serve(accounts());
    const [method, path] = endpoint.split(' ') as [string, string];
    if (path === '/v1/auth/session') {
      await assertStatus(await request('POST', '/v1/auth/pin', undefined, { phone }), 202, 'request phone PIN');
    }
    await assertStatus(await request(method, path, undefined, payload), status, 'public request');
  });

  test.each(serviceEndpoints)('$endpoint requires service credentials', async ({ endpoint, rejected }) => {
    const { options } = await fixture();
    const [method, path] = endpoint.split(' ') as [string, string];
    const webhook = path === '/v1/webhooks/payments';
    const body = JSON.stringify({ id: 'fixture-event', type: 'CHARGE_FAILED', reference: 'unrelated', amount: { cents: 28750, currency: 'ZAR' } });
    const request = await serve(options);
    await assertStatus(await request(method, path, undefined, body), rejected, 'no service credentials');
    await assertStatus(await request(method, path, 'client', body), rejected, 'user session token');
    if (webhook) {
      const headers = options.paymentProvider.signMessage(Buffer.from(body));
      await assertStatus(await request(method, path, undefined, body, headers), 200, 'verified provider');
    } else {
      await assertStatus(await request(method, path, options.tasksSecret), 200, 'scheduler credentials');
    }
  });
});

const writes = (method: string) => method !== 'GET';

describe('the limit on changes per account', () => {
  const cases = Object.values(groups).flat();

  async function send(entry: EndpointCase, accountWrites: number) {
    const f = await fixture(entry.booking);
    const request = await serve({
      ...f.options, codeLimits: { accountWrites }, ...(entry.afterStart && { now: () => Date.parse(start) }),
    });
    const [method, template] = entry.endpoint.split(' ') as [string, string];
    const body = typeof entry.payload === 'function' ? entry.payload(f) : entry.payload;
    return { method, response: await request(method, entry.path?.(f) ?? template, entry.actor, body) };
  }

  test.each(cases)('with no changes left: $endpoint', async (entry) => {
    const { method, response } = await send(entry, 0);
    if (!writes(method)) return expect(response.status).not.toBe(429);
    expect(response.status).toBe(429);
    const { error } = await response.json() as { error: { code: string; details: { reason: string; retry_after_seconds: number } } };
    expect(error).toMatchObject({ code: 'rate_limited', details: { reason: 'too_many_requests' } });
    expect(response.headers.get('Retry-After')).toBe(String(error.details.retry_after_seconds));
    expect(error.details.retry_after_seconds).toBeGreaterThanOrEqual(1);
    expect(error.details.retry_after_seconds).toBeLessThanOrEqual(60);
  });

  // One change is allowed, so a request that counted twice would be refused.
  test.each(cases.filter(({ endpoint }) => !endpoint.startsWith('GET ')))('counts once: $endpoint', async (entry) => {
    expect((await send(entry, 1)).response.status).not.toBe(429);
  });

  test.each(publicEndpoints)('does not limit $endpoint', async ({ endpoint, payload }) => {
    const request = await serve({ ...accounts(), codeLimits: { accountWrites: 0 } });
    const [method, path] = endpoint.split(' ') as [string, string];
    expect((await request(method, path, undefined, payload)).status).not.toBe(429);
  });

  test.each(serviceEndpoints)('does not limit $endpoint', async ({ endpoint }) => {
    const { options } = await fixture();
    const request = await serve({ ...options, codeLimits: { accountWrites: 0 } });
    const [method, path] = endpoint.split(' ') as [string, string];
    const body = JSON.stringify({ id: 'fixture-event', type: 'CHARGE_FAILED', reference: 'unrelated', amount: { cents: 28750, currency: 'ZAR' } });
    const headers = path === '/v1/webhooks/payments' ? options.paymentProvider.signMessage(Buffer.from(body)) : undefined;
    expect((await request(method, path, options.tasksSecret, body, headers)).status).toBe(200);
  });
});

describe('the log', () => {
  const charge = JSON.stringify({ id: 'fixture-event', type: 'CHARGE_SUCCEEDED', reference: randomUUID(), amount: { cents: 28750, currency: 'ZAR' } });

  test.each([
    ...Object.values(groups).flat().map(({ endpoint }) => ({ endpoint, payload: undefined })),
    // One without a payload, such as GET /health, does no work here that could fail.
    ...publicEndpoints.filter(({ payload }) => payload),
    ...serviceEndpoints.map(({ endpoint }) => ({ endpoint, payload: charge })),
  ])(
    'gets no line for a refused request and one for an unexpected error: $endpoint', async ({ endpoint, payload }) => {
      const { options } = await fixture();
      const fail = () => Promise.reject(new DbError('57P01'));
      const emailOutbox = new EmailOutbox({ transaction: fail }, { send: vi.fn() });
      vi.spyOn(emailOutbox, 'start').mockReturnValue(() => {});
      vi.spyOn(options.reconciliation, 'ledgerEntries').mockImplementation(fail);
      vi.spyOn(options.reconciliation, 'replace').mockImplementation(fail);
      const request = await serve({
        ...options, emailOutbox, auth: { fixturePhone: fail }, signInAttempts: { use: fail, count: fail }, systemDb: { transaction: fail },
      });
      const lines: unknown[][] = [];
      const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation((...line) => void lines.push(line)));
      onTestFinished(() => logs.forEach((log) => log.mockRestore()));
      const [method, template] = endpoint.split(' ') as [string, string];
      const path = template.replace(/\{[^}]+\}/g, () => randomUUID());

      const refused = await request(method, path);
      expect(Math.floor(refused.status / 100)).toBe(4);
      expect(lines).toEqual([]);

      const token = path.startsWith('/v1/tasks/') ? options.tasksSecret : 'probe';
      const failed = await request(method, path, token, payload, options.paymentProvider.signMessage(Buffer.from(charge)));
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({ error: { code: 'internal_error', message: expect.any(String) } });
      expect(lines).toEqual([[`Request failed: ${canonical(endpoint)} (DbError 57P01)`]]);
    });
});

describe('a refused change moves no money', () => {
  async function limited(status?: BookingStatus) {
    const f = await fixture(status);
    let clock = now;
    const request = await serve({ ...f.options, codeLimits: { accountWrites: 1 }, now: () => clock });
    const useUp = async (actor: Actor) => assertStatus(
      await request('PATCH', '/v1/me', actor, { settings: { notifications: { message: false } } }), 200, 'another change');
    const refused = async (response: Promise<Response>) => assertStatus(await response, 429, 'over the limit');
    return { f, request, useUp, refused, wait: () => { clock += 60_000; } };
  }
  const key = { 'Idempotency-Key': 'money-fixture' };

  test('hire', async () => {
    const { f, request, useUp, refused, wait } = await limited();
    const checkout = vi.spyOn(f.options.paymentProvider, 'createCheckout');
    const send = () => request('POST', `/v1/applications/${f.applicationId}/hire`, 'client', undefined, key);
    await useUp('client');
    await refused(send());
    expect(checkout).not.toHaveBeenCalled();
    expect(f.options.bookings.bookings.size).toBe(0);
    wait();
    await assertStatus(await send(), 201, 'after the wait');
  });

  test('checkout', async () => {
    const { f, request, useUp, refused, wait } = await limited('awaiting_payment');
    f.options.bookings.bookings.get(f.bookingId)!.booking.expires_at = new Date(now + 600_000).toISOString();
    const checkout = vi.spyOn(f.options.paymentProvider, 'createCheckout');
    const send = () => request('POST', `/v1/bookings/${f.bookingId}/checkout`, 'client', undefined, key);
    await useUp('client');
    await refused(send());
    expect(checkout).not.toHaveBeenCalled();
    expect(f.options.bookings.bookings.get(f.bookingId)!.booking.status).toBe('awaiting_payment');
    wait();
    const paid = await send();
    expect(paid.status).toBe(200);
    const answer = await paid.json();
    await refused(send());
    wait();
    const again = await send();
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(answer);
    expect(checkout).toHaveBeenCalledTimes(1);
  });

  test('cancel', async () => {
    const { f, request, useUp, refused, wait } = await limited('funded');
    const cancel = vi.spyOn(f.options.cancellations, 'cancel');
    const send = () => request('POST', `/v1/bookings/${f.bookingId}/cancel`, 'worker', { refund_cents: 28750 }, key);
    await useUp('worker');
    await refused(send());
    expect(cancel).not.toHaveBeenCalled();
    expect(f.options.bookings.bookings.get(f.bookingId)!.booking.status).toBe('funded');
    wait();
    await assertStatus(await send(), 200, 'after the wait');
  });

  test('payout account', async () => {
    const { f, request, useUp, refused, wait } = await limited();
    const register = vi.spyOn(f.options.paymentProvider, 'registerPayoutAccount');
    const send = () => request('POST', '/v1/me/payout-account', 'worker',
      { accountHolder: 'Fixture User', bankCode: '000', accountNumber: '000000', accountType: 'savings' }, key);
    await useUp('worker');
    await refused(send());
    expect(register).not.toHaveBeenCalled();
    expect(await f.options.payoutAccounts.find(actorIds.worker)).toBeNull();
    wait();
    await assertStatus(await send(), 200, 'after the wait');
  });
});

test('the email outbox task requires a key, drains once per key and reports missing configuration', async () => {
  const { options } = await fixture();
  const drain = vi.spyOn(options.emailOutbox, 'drain');
  const request = await serve(options);
  const path = '/v1/tasks/email-outbox';
  const call = (key: string) => request('POST', path, options.tasksSecret, undefined, { 'Idempotency-Key': key });
  await assertStatus(await call(''), 422, 'missing idempotency key');
  const success = await call('email-outbox-fixture');
  expect(success.status).toBe(200);
  await expect(success.json()).resolves.toEqual({ sent: 0, failed: 0 });
  const replay = await call('email-outbox-fixture');
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  await expect(replay.json()).resolves.toEqual({ sent: 0, failed: 0 });
  expect(drain).toHaveBeenCalledTimes(1);

  const unavailable = await serve({ ...options, emailOutbox: undefined });
  await assertStatus(await unavailable('POST', path, options.tasksSecret), 503, 'unconfigured outbox');
  const noSecret = await serve({ ...options, tasksSecret: undefined });
  await assertStatus(await noSecret('POST', path), 503, 'unconfigured scheduler');
});

// Expand the router's literals, optional suffixes and alternatives into path templates.
function routePatterns(pattern: string): string[] {
  const group = /\((?:\?:)?([^()]*)\)(\?)?/.exec(pattern);
  if (!group) return [pattern];
  const alternatives = group[1]!.split('|');
  if (group[2]) alternatives.push('');
  return alternatives.flatMap((alternative) => routePatterns(
    pattern.slice(0, group.index) + alternative + pattern.slice(group.index + group[0].length),
  ));
}

function routeCandidates() {
  const sourceDir = new URL('./', import.meta.url);
  const files = ['server.ts', ...readdirSync(sourceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && readdirSync(new URL(`${entry.name}/`, sourceDir)).includes('routes.ts'))
    .map(({ name }) => `${name}/routes.ts`)];
  const paths = new Set<string>();
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, sourceDir), 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isStringLiteral(node) && /^\/(?:health$|v1\/[\w/-]+$)/.test(node.text)) paths.add(node.text);
      if (ts.isRegularExpressionLiteral(node) && node.text.startsWith('/^\\/v1\\/') && node.text.endsWith('$/')) {
        const template = node.text.slice(2, -2).replaceAll('\\/', '/').replaceAll('([^/]+)', '{id}').replaceAll('[^/]+', '{id}');
        for (const path of routePatterns(template)) {
          expect(path, `Unsupported route expression in ${file}`).toMatch(/^\/(?:[\w/-]|\{id\})+$/);
          paths.add(path);
        }
      }
      // Device actions share the token route. Its handler reserves literal segments.
      if (file === 'devices/routes.ts' && ts.isBinaryExpression(node) && node.left.getText() === 'segment'
        && node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && ts.isStringLiteral(node.right)) {
        paths.add(`/v1/me/devices/${node.right.text}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return paths;
}

const canonical = (route: string) => route.replace(/\{[^}]+\}/g, '{id}');

test('route registrations, access table and endpoint cases cover the same methods and paths', async () => {
  const markdown = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8');
  const accessTable = markdown.split('## Access by endpoint\n')[1]?.split('\n## ')[0] ?? '';
  const rows = Array.from(accessTable.matchAll(/^\| `([A-Z]+ \/[^ `]+)`/gm), ([, route]) => canonical(route!));
  const endpointCases = [...Object.values(groups).flat(), ...publicEndpoints, ...serviceEndpoints];
  for (const entry of endpointCases) {
    const { endpoint, foreign } = entry;
    const hasScope = ('scoped' in entry && typeof entry.scoped === 'function')
      || (typeof foreign === 'string' ? /^n\/a: \S/.test(foreign) : !!foreign);
    expect(hasScope, `Missing record scope check or n/a reason for ${endpoint}`).toBe(true);
  }
  const cases = endpointCases.map(({ endpoint }) => canonical(endpoint));
  expect(rows.length).toBeGreaterThan(0);
  expect(rows).toHaveLength(new Set(rows).size);
  expect(cases.sort()).toEqual(rows.sort());

  const { options } = await fixture();
  const request = await serve(options);
  const routes: string[] = [];
  for (const template of routeCandidates()) {
    const path = template.replaceAll('{id}', actorIds.client);
    // OPTIONS without a CORS origin asks the router which methods it accepts.
    const response = await request('OPTIONS', path, template.startsWith('/v1/tasks/') ? options.tasksSecret : 'probe');
    const allow = response.headers.get('Allow');
    await response.arrayBuffer();
    if (allow) {
      expect(response.status).toBe(405);
      routes.push(...allow.split(/,\s*/).map((method) => `${method} ${template}`));
    } else {
      expect(response.status, template).toBe(404);
      // A public route may use a direct method check and fall through to 404 for OPTIONS.
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
        const candidate = await request(method, path, 'probe');
        if (candidate.status !== 404 && candidate.status !== 405) routes.push(`${method} ${template}`);
        await candidate.arrayBuffer();
      }
    }
  }
  expect([...new Set(routes)].sort()).toEqual(rows);
});
