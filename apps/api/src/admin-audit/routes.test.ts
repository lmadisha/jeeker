import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { InMemoryAdminDisputeRepository } from '../admin-disputes/dispute.repository.fake';
import { InMemoryFailedPaymentRepository } from '../admin-failed-payments/failed-payment.repository.fake';
import { InMemoryAdminCategoryRepository } from '../admin-categories/category.repository.fake';
import { InMemoryAdminJobRepository } from '../admin-jobs/job-review.repository.fake';
import { InMemoryAdminUserRepository } from '../admin-users/user-admin.repository.fake';
import { InMemoryAdminReportRepository } from '../admin-reports/report-review.repository.fake';
import { InMemoryAdminVerificationRepository } from '../admin-verifications/verification.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { InMemoryReportRepository } from '../reports/report.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminAuditRepository, type FakeMoneyRow } from './audit.repository.fake';

const category = {
  id: '20000000-0000-4000-8000-000000000001',
  name: 'Gardening',
  needs_review: true,
};
const requirement = {
  id: '30000000-0000-4000-8000-000000000001',
  name: 'Safety certificate',
  categoryId: category.id,
  isActive: true,
};
const disputeId = '40000000-0000-4000-8000-000000000002';
const ids = {
  client: '10000000-0000-4000-8000-000000000001',
  worker: '10000000-0000-4000-8000-000000000002',
  newStaff: '10000000-0000-4000-8000-000000000003',
  moderator: '10000000-0000-4000-8000-000000000004',
  support: '10000000-0000-4000-8000-000000000005',
  finance: '10000000-0000-4000-8000-000000000006',
  super: '10000000-0000-4000-8000-000000000007',
  other: '10000000-0000-4000-8000-000000000008',
};
// The response bodies are checked field by field below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (response: Response) => response.json() as Promise<any>;
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture() {
  const account = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
    id,
    types: [],
    adminLevel: null,
    idVerified: false,
    hasPayoutAccount: false,
    suspended: false,
    detailsComplete: true,
    firstName: id.slice(-1),
    ...over,
  });
  const accounts = [
    account(ids.client, { types: ['client'] }),
    account(ids.worker, { types: ['worker'] }),
    account(ids.other, { types: ['worker'] }),
    account(ids.newStaff),
    account(ids.moderator, { adminLevel: 'moderator', firstName: 'Mo' }),
    account(ids.support, { adminLevel: 'support' }),
    account(ids.finance, { adminLevel: 'finance' }),
    account(ids.super, { adminLevel: 'super_admin', firstName: 'Sue' }),
  ];
  const users = new InMemoryUserRepository(accounts);
  const notifications = new InMemoryNotificationRepository();
  const offerings = new InMemoryOfferingRepository([category]);
  await offerings.save(ids.worker, category.id, {
    rate_cents: null,
    currency: 'ZAR',
    base_location: { lat: -33, lng: 18 },
    max_distance_km: 25,
    availability: { days: [] },
    is_active: false,
  });
  const certificates = new InMemoryCertificateRepository(offerings, [requirement]);
  await certificates.submit(ids.worker, requirement.id, 'certificates/w/private', async () => {});
  const certificateId = certificates.certificates.get(`${ids.worker}:${requirement.id}`)!.id!;
  const idDocuments = new InMemoryIdDocumentRepository();
  await idDocuments.submit(ids.other, 'id-documents/o/private', async () => {});
  const documentId = idDocuments.records.get(ids.other)!.id;
  const jobs = new InMemoryJobRepository([category], undefined, users);
  const job = await jobs.create(ids.client, {
    category_id: category.id,
    title: 'Mow',
    description: 'Lawn.',
    starts_at: '2099-01-01T08:00:00.000Z',
    location: { lat: -33.9, lng: 18.4 },
    address: '1 Private Road',
    area: 'Sea Point',
    price_cents: 25000,
    currency: 'ZAR',
    workers_needed: 1,
    status: 'in_review',
  });
  const verifications = new InMemoryAdminVerificationRepository(
    idDocuments,
    users,
    notifications,
    certificates,
  );
  const adminJobs = new InMemoryAdminJobRepository(jobs, users, notifications);
  const createdAt = new Date().toISOString();
  const adminDisputes = new InMemoryAdminDisputeRepository(users, [{
    partyIds: [ids.client, ids.worker],
    detail: {
      id: disputeId, createdAt, reason: 'The work is incomplete.', raisedBy: ids.client,
      evidenceKeys: [], proofKeys: [], messages: [], resolution: null,
      booking: {
        id: disputeId, title: 'Mow', status: 'disputed', priceCents: 10000, feeCents: 1500,
        currency: 'ZAR', startsAt: createdAt, fundedAt: createdAt, markedDoneAt: null,
        clientFirstName: null, workerFirstName: null,
      },
      ledger: [{ id: disputeId, type: 'hold', amountCents: 11500, currency: 'ZAR', createdAt }],
    },
  }]);
  const adminUsers = new InMemoryAdminUserRepository(users);
  const failedPayments = new InMemoryFailedPaymentRepository(users, [{
    partyIds: [ids.client, ids.worker],
    payment: {
      kind: 'refund', id: disputeId, bookingId: disputeId, reference: disputeId, providerEventId: null, jobTitle: 'Mow',
      amountCents: 11500, currency: 'ZAR', reason: null, attempts: 8, errorCode: 'refund_provider_error', failedAt: createdAt,
    },
  }]);
  const adminCategories = new InMemoryAdminCategoryRepository(users, [{ ...category }], [{ ...requirement }]);
  const reports = new InMemoryReportRepository(users, jobs);
  const filed = await reports.create(ids.client, {
    targetType: 'user',
    targetId: ids.worker,
    reason: 'harassment',
  });
  const reportId = typeof filed === 'string' ? filed : filed.report.id;
  const adminReports = new InMemoryAdminReportRepository(reports, users, jobs);
  const money: FakeMoneyRow[] = [];
  const audit = new InMemoryAdminAuditRepository(users, {
    audit: () => [...verifications.audit, ...adminJobs.audit, ...adminReports.audit, ...adminCategories.audit, ...adminUsers.audit, ...adminDisputes.audit, ...failedPayments.audit],
    money: () => money,
  });
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users,
    offerings,
    certificates,
    idDocuments,
    jobs,
    notifications,
    adminVerifications: verifications,
    adminJobs,
    adminCategories,
    reports,
    adminReports,
    adminAudit: audit,
    adminDisputes,
    adminUsers,
    failedPayments,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (
    method: string,
    url: string,
    actor: string,
    body?: unknown,
    key: string | null = 'key',
  ) =>
    fetch(origin + url, {
      method,
      headers: {
        Authorization: `Bearer ${actor}`,
        'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = (url: string, actor = ids.super) => send('GET', url, actor);
  const setLevel = (
    target: string,
    level: unknown,
    actor = ids.super,
    key: string | null = 'key',
  ) => send('PUT', `/v1/admin/users/${target}/admin-level`, actor, { level }, key);
  return {
    accounts,
    users,
    send,
    get,
    setLevel,
    audit,
    money,
    documentId,
    certificateId,
    job,
    reportId,
    adminJobs,
    verifications,
  };
}

test.each([ids.client, ids.worker, ids.support, ids.finance, ids.moderator])(
  'refuses %s the log, the staff list and level changes',
  async (actor) => {
    const { get, setLevel } = await fixture();
    expect((await get('/v1/admin/audit-log', actor)).status).toBe(403);
    expect((await get('/v1/admin/staff', actor)).status).toBe(403);
    expect((await setLevel(ids.newStaff, 'support', actor)).status).toBe(403);
  },
);

test('a super admin lists staff, grants, changes and removes a level, each leaving one audit row', async () => {
  const { get, setLevel, users, audit } = await fixture();
  const staff = await json(await get('/v1/admin/staff'));
  expect(staff.staff).toHaveLength(4);
  expect(staff.staff).toContainEqual({ id: ids.super, firstName: 'Sue', level: 'super_admin' });

  const granted = await setLevel(ids.newStaff, 'support');
  expect(granted.status).toBe(200);
  await expect(json(granted)).resolves.toEqual({ user: { id: ids.newStaff, level: 'support' } });
  expect((await users.findById(ids.newStaff))?.adminLevel).toBe('support');
  expect((await setLevel(ids.newStaff, 'finance', ids.super, 'two')).status).toBe(200);
  const removed = await setLevel(ids.newStaff, null, ids.super, 'three');
  await expect(json(removed)).resolves.toEqual({ user: { id: ids.newStaff, level: null } });
  expect((await users.findById(ids.newStaff))?.adminLevel).toBeNull();
  expect(audit.audit.map((row) => [row.action, row.targetId, row.details])).toEqual([
    ['admin_level.set', ids.newStaff, { from: null, to: 'support' }],
    ['admin_level.set', ids.newStaff, { from: 'support', to: 'finance' }],
    ['admin_level.set', ids.newStaff, { from: 'finance', to: null }],
  ]);
});

test('refuses own row, client and worker targets, unknown users and bad bodies', async () => {
  const { setLevel, send, audit } = await fixture();
  expect((await setLevel(ids.super, 'support')).status).toBe(403);
  for (const target of [ids.client, ids.worker]) {
    const response = await setLevel(target, 'support');
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe('not_staff_account');
  }
  expect((await setLevel('10000000-0000-4000-8000-0000000000ff', 'support')).status).toBe(404);
  expect((await setLevel('not-a-uuid', 'support')).status).toBe(404);
  expect((await setLevel(ids.newStaff, 'owner')).status).toBe(422);
  expect((await setLevel(ids.newStaff, undefined)).status).toBe(422);
  expect(
    (
      await send('PUT', `/v1/admin/users/${ids.newStaff}/admin-level`, ids.super, {
        level: 'support',
        extra: 1,
      })
    ).status,
  ).toBe(422);
  expect((await setLevel(ids.newStaff, 'support', ids.super, null)).status).toBe(422);
  expect(
    (
      await send('POST', `/v1/admin/users/${ids.newStaff}/admin-level`, ids.super, {
        level: 'support',
      })
    ).status,
  ).toBe(405);
  expect(audit.audit).toEqual([]);
});

test('retrying a level change replays it and writes one audit row', async () => {
  const { setLevel, audit } = await fixture();
  const results = await Promise.all([
    setLevel(ids.newStaff, 'support'),
    setLevel(ids.newStaff, 'support'),
  ]);
  expect(results.map((response) => response.status)).toEqual([200, 200]);
  expect((await setLevel(ids.newStaff, 'support', ids.super, 'other-key')).status).toBe(200);
  expect(audit.audit).toHaveLength(1);
  expect((await setLevel(ids.newStaff, 'finance')).status).toBe(409);
});

test('every admin write route leaves exactly one audit row, and only a super admin reads them', async () => {
  const { send, get, documentId, certificateId, job, reportId } = await fixture();
  // Entries are ordered by time, then id: keep each step in its own millisecond.
  const step = async (response: Promise<Response>) => {
    expect((await response).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 2));
  };
  const rows = async () => (await json(await get('/v1/admin/audit-log'))).entries;

  await step(
    send(
      'POST',
      `/v1/admin/verifications/${documentId}/decision`,
      ids.moderator,
      { decision: 'approve' },
      'a',
    ),
  );
  expect(await rows()).toHaveLength(1);
  await step(
    send(
      'POST',
      `/v1/admin/certificates/${certificateId}/decision`,
      ids.moderator,
      { decision: 'reject', reason: 'Blurry' },
      'b',
    ),
  );
  expect(await rows()).toHaveLength(2);
  await step(
    send('POST', `/v1/admin/jobs/${job.id}/decision`, ids.moderator, { decision: 'release' }, 'c'),
  );
  expect(await rows()).toHaveLength(3);
  await step(
    send(
      'POST',
      `/v1/admin/reports/${reportId}/decision`,
      ids.moderator,
      { decision: 'dismiss' },
      'r',
    ),
  );
  expect(await rows()).toHaveLength(4);
  await step(
    send(
      'PUT',
      `/v1/admin/users/${ids.newStaff}/admin-level`,
      ids.super,
      { level: 'finance' },
      'd',
    ),
  );
  expect(await rows()).toHaveLength(5);
  await step(send('POST', `/v1/admin/users/${ids.client}/suspend`, ids.moderator, { suspend: true, reason: 'Spam' }, 'i'));
  const body = { name: 'Painting', needsReview: false, isActive: true };
  await step(send('POST', '/v1/admin/categories', ids.super, body, 'e').then((r) => (r.status === 201 ? new Response() : r)));
  const { id: paintingId } = (await json(await get('/v1/admin/categories'))).categories.find(
    (item: { name: string }) => item.name === 'Painting',
  );
  await step(send('PUT', `/v1/admin/categories/${paintingId}`, ids.super, { ...body, isActive: false }, 'f'));
  await step(
    send('POST', `/v1/admin/categories/${category.id}/requirements`, ids.super, { name: 'Ladder training', isActive: true }, 'g').then(
      (r) => (r.status === 201 ? new Response() : r),
    ),
  );
  await step(
    send('PUT', `/v1/admin/categories/${category.id}/requirements/${requirement.id}`, ids.super, { name: 'Safety certificate', isActive: false }, 'h'),
  );
  const entries = await rows();
  expect(entries.map((entry: { action: string }) => entry.action)).toEqual([
    'category_requirement.update',
    'category_requirement.create',
    'category.update',
    'category.create',
    'user.suspend',
    'admin_level.set',
    'report.dismiss',
    'job.release',
    'certificate.reject',
    'id_document.approve',
  ]);
  expect(entries[0]).toMatchObject({
    kind: 'admin',
    actorFirstName: 'Sue',
    targetType: 'category_requirement',
    targetId: requirement.id,
  });
  await step(send('POST', `/v1/admin/disputes/${disputeId}/resolve`, ids.finance, { decision: 'release' }, 'j'));
  const withDispute = await rows();
  expect(withDispute).toHaveLength(entries.length + 1);
  expect(withDispute.find((entry: { action: string }) => entry.action === 'dispute.resolve')).toMatchObject({
    targetType: 'dispute', targetId: disputeId,
  });
  await step(send('POST', `/v1/admin/failed-payments/refund/${disputeId}/retry`, ids.finance, undefined, 'k'));
  const withRetry = await rows();
  expect(withRetry).toHaveLength(withDispute.length + 1);
  expect(withRetry.find((entry: { action: string }) => entry.action === 'refund.retry')).toMatchObject({
    targetType: 'refund', targetId: disputeId,
  });
  expect((await get('/v1/admin/audit-log', ids.finance)).status).toBe(403);
  expect((await get('/v1/admin/audit-log', ids.moderator)).status).toBe(403);
});

test('details outside from, to and reason are never returned', async () => {
  const { get, adminJobs } = await fixture();
  adminJobs.audit.push({
    id: '50000000-0000-4000-8000-000000000001',
    createdAt: '2026-01-01T00:00:00.000Z',
    actorId: ids.moderator,
    action: 'job.remove',
    targetType: 'job',
    targetId: ids.client,
    details: { reason: 'Spam', path: 'private/file' },
  });
  expect((await json(await get('/v1/admin/audit-log'))).entries[0].details).toEqual({
    reason: 'Spam',
  });
});

test('the walk covers every admin write route', () => {
  // A new write route must be added to the walk above, then to this count.
  // Reconciliation is a scheduler write; the admin reconciliation route is read-only.
  const src = join(dirname(fileURLToPath(import.meta.url)), '..');
  const counts = Object.fromEntries(
    readdirSync(src)
      .filter((name) => name.startsWith('admin-'))
      .map((name) => {
        const file = join(src, name, 'routes.ts');
        return [
          name,
          existsSync(file) ? readFileSync(file, 'utf8').split('requireKey: true').length - 1 : 0,
        ];
      }),
  );
  // admin-categories serves all four category writes from one handler.
  // admin-verifications serves both the ID document and the certificate decision from one handler.
  expect(counts).toEqual({
    'admin-audit': 1,
    'admin-disputes': 1,
    'admin-failed-payments': 1,
    'admin-categories': 1,
    'admin-jobs': 1,
    'admin-overview': 0,
    'admin-users': 1,
    'admin-reports': 1,
    'admin-verifications': 1,
  });
});

test('merges money movements, pages newest first with a cursor and filters by target type', async () => {
  const { get, money, adminJobs } = await fixture();
  const booking = '40000000-0000-4000-8000-000000000001';
  for (let i = 0; i < 60; i++) {
    adminJobs.audit.push({
      id: `50000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      actorId: ids.moderator,
      action: 'job.release',
      targetType: 'job',
      targetId: booking,
      details: {},
    });
  }
  money.push({
    id: '60000000-0000-4000-8000-000000000001',
    createdAt: '2026-01-01T00:30:30.000Z',
    type: 'hold',
    amountCents: 25000,
    currency: 'ZAR',
    bookingId: booking,
  });
  const first = await json(await get('/v1/admin/audit-log'));
  expect(first.entries).toHaveLength(50);
  expect(first.entries[0].createdAt).toBe('2026-01-01T00:59:00.000Z');
  expect(first.nextCursor).toEqual(expect.any(String));
  const second = await json(await get(`/v1/admin/audit-log?cursor=${first.nextCursor}`));
  expect(second.entries).toHaveLength(11);
  expect(second.nextCursor).toBeNull();
  const all = [...first.entries, ...second.entries];
  expect(all.filter((entry: { kind: string }) => entry.kind === 'money')).toHaveLength(1);
  expect(new Set(all.map((entry: { id: string }) => entry.id)).size).toBe(61);
  const filtered = await json(await get('/v1/admin/audit-log?targetType=booking'));
  expect(filtered.entries).toEqual([
    {
      kind: 'money',
      id: '60000000-0000-4000-8000-000000000001',
      type: 'hold',
      amountCents: 25000,
      currency: 'ZAR',
      bookingId: booking,
      createdAt: '2026-01-01T00:30:30.000Z',
    },
  ]);
  expect((await get('/v1/admin/audit-log?cursor=junk')).status).toBe(422);
  const badDate = Buffer.from(
    JSON.stringify(['9999-99-99T99:99:99Z', '50000000-0000-4000-8000-000000000001']),
  ).toString('base64url');
  expect((await get(`/v1/admin/audit-log?cursor=${badDate}`)).status).toBe(422);
  expect((await get('/v1/admin/audit-log?targetType=Bad-Type')).status).toBe(422);
});
