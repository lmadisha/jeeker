import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { VerificationImageResponse } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminVerificationRepository } from './verification.repository.fake';

const category = { id: 'event', name: 'Event setup', needs_review: false };
const requirement = { id: '00000000-0000-4000-8000-000000000001', name: 'Safety certificate', categoryId: category.id, isActive: true };
const reviewer = 'reviewer';
const superAdmin = 'super';
const queue = '/v1/admin/verifications';
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  servers.splice(0).forEach((server) => server.close());
  vi.restoreAllMocks();
});

async function fixture() {
  const account = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
    id, types: [], adminLevel: null, idVerified: false, hasPayoutAccount: false,
    suspended: false, detailsComplete: true, firstName: id, ...over,
  });
  const accounts = [
    account('worker', { types: ['worker'], firstName: 'Ari' }), account('other', { types: ['worker'], firstName: 'Sam' }),
    account(reviewer, { types: ['worker'], adminLevel: 'moderator' }), account('support', { adminLevel: 'support' }),
    account(superAdmin, { adminLevel: 'super_admin' }),
  ];
  const users = new InMemoryUserRepository(accounts);
  const offerings = new InMemoryOfferingRepository([category]);
  for (const id of ['worker', 'other', reviewer]) {
    await offerings.save(id, category.id, {
      rate_cents: null, currency: 'ZAR', base_location: { lat: -33, lng: 18 },
      max_distance_km: 25, availability: { days: [] }, is_active: false,
    });
  }
  const certificates = new InMemoryCertificateRepository(offerings, [requirement]);
  const path = (id: string) => `certificates/${id}/private-fixture`;
  for (const id of ['worker', 'other', reviewer]) {
    await certificates.submit(id, requirement.id, path(id), async () => {});
    certificates.certificates.get(`${id}:${requirement.id}`)!.submittedAt = id === 'worker' ? '2026-12-12T08:00:00.000Z' : '2026-12-12T09:00:00.000Z';
  }
  const idDocuments = new InMemoryIdDocumentRepository();
  await idDocuments.submit('other', 'id-documents/other/private-fixture', async () => {});
  idDocuments.records.get('other')!.submittedAt = '2026-12-12T08:30:00.000Z';
  const id = certificates.certificates.get(`worker:${requirement.id}`)!.id!;
  const storage = new FakeStorageAdapter();
  const notifications = new InMemoryNotificationRepository();
  const verifications = new InMemoryAdminVerificationRepository(idDocuments, users, notifications, certificates);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users, storage, certificates, offerings, idDocuments, adminVerifications: verifications, notifications,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = (url: string, actor = reviewer) => fetch(base + url, { headers: { Authorization: `Bearer ${actor}` } });
  function decide(input: unknown, key: string | null = 'decision', actor = reviewer, certificate = id) {
    return fetch(`${base}/v1/admin/certificates/${certificate}/decision`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(input),
    });
  }
  return { id, path: path('worker'), get, decide, storage, certificates, idDocuments, verifications, notifications };
}

test('the queue lists pending certificates beside ID documents, oldest first, without the reviewer’s own', async () => {
  const { id, get, certificates } = await fixture();
  const response = await get(queue);
  await expect(response.json()).resolves.toEqual({ verifications: [
    { id, kind: 'certificate', userId: 'worker', firstName: 'Ari', submittedAt: '2026-12-12T08:00:00.000Z',
      requirementName: 'Safety certificate', categoryName: 'Event setup' },
    { id: expect.any(String), kind: 'id_document', userId: 'other', firstName: 'Sam', submittedAt: '2026-12-12T08:30:00.000Z' },
    { id: certificates.certificates.get(`other:${requirement.id}`)!.id, kind: 'certificate', userId: 'other', firstName: 'Sam',
      submittedAt: '2026-12-12T09:00:00.000Z', requirementName: 'Safety certificate', categoryName: 'Event setup' },
  ] });
});

test.each(['worker', 'support'])('refuses certificate image and decision access for %s', async (actor) => {
  const { id, get, decide } = await fixture();
  expect((await get(`/v1/admin/certificates/${id}/image`, actor)).status).toBe(403);
  expect((await decide({ decision: 'approve' }, 'key', actor)).status).toBe(403);
});

test('signs a five minute certificate link and never reports the path or link', async () => {
  const { id, path, get, storage } = await fixture();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const secret = 'https://fixture.invalid/?signed=private';
  const sign = vi.spyOn(storage, 'signedReadUrl')
    .mockResolvedValueOnce(secret).mockRejectedValueOnce(new Error(`${path} ${secret}`));
  const response = await get(`/v1/admin/certificates/${id}/image`);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(((await response.json()) as VerificationImageResponse).url).toBe(secret);
  expect(sign).toHaveBeenCalledWith(path, 300);
  const failure = await get(`/v1/admin/certificates/${id}/image`);
  expect(failure.status).toBe(500);
  const reported = JSON.stringify([await failure.text(), log.mock.calls, error.mock.calls]);
  expect(reported).not.toContain(path);
  expect(reported).not.toContain(secret);
});

test('approves once, audits it, tells the worker and marks the certificate approved', async () => {
  const { id, decide, verifications, notifications, certificates } = await fixture();
  const results = await Promise.all([decide({ decision: 'approve' }), decide({ decision: 'approve' })]);
  for (const response of results) {
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ verification: { id, status: 'approved' } });
  }
  expect((await decide({ decision: 'approve' }, 'another')).status).toBe(200);
  expect((await decide({ decision: 'reject', reason: 'Late' }, 'third')).status).toBe(409);
  expect((await decide({ decision: 'approve' }, 'fourth', superAdmin)).status).toBe(409);
  expect(certificates.certificates.get(`worker:${requirement.id}`)).toMatchObject({ status: 'approved', decidedBy: reviewer });
  expect(verifications.audit).toMatchObject([{ actorId: reviewer, action: 'certificate.approve', targetType: 'certificate', targetId: id, details: {} }]);
  expect(notifications.rows).toMatchObject([{ user_id: 'worker', kind: 'certificate_approved', path: '/certificates', params: { certificateId: id } }]);
});

test('requires a key and a reason, then stores the rejection and tells the worker', async () => {
  const { id, decide, verifications, notifications, certificates } = await fixture();
  expect((await decide({ decision: 'approve' }, null)).status).toBe(422);
  for (const reason of [undefined, ' ', 'x'.repeat(501)]) {
    expect((await decide({ decision: 'reject', reason })).status).toBe(422);
  }
  expect((await decide({ decision: 'reject', reason: '  Unreadable  ' })).status).toBe(200);
  expect(certificates.certificates.get(`worker:${requirement.id}`)).toMatchObject({ status: 'rejected', rejectionReason: 'Unreadable' });
  expect(verifications.audit).toMatchObject([{ actorId: reviewer, action: 'certificate.reject', targetType: 'certificate', targetId: id, details: { reason: 'Unreadable' } }]);
  expect(notifications.rows).toMatchObject([{ user_id: 'worker', kind: 'certificate_rejected', path: '/certificates', params: { certificateId: id } }]);
});

test('refuses self-review, unknown ids and an ID document id on the certificate route', async () => {
  const { get, decide, certificates, idDocuments } = await fixture();
  const own = certificates.certificates.get(`${reviewer}:${requirement.id}`)!.id!;
  expect((await get(`/v1/admin/certificates/${own}/image`)).status).toBe(403);
  expect((await decide({ decision: 'approve' }, 'self', reviewer, own)).status).toBe(403);
  const missing = '10000000-0000-4000-8000-000000000099';
  expect((await decide({ decision: 'approve' }, 'missing', reviewer, missing)).status).toBe(404);
  const document = idDocuments.records.get('other')!.id!;
  expect((await decide({ decision: 'approve' }, 'wrong', reviewer, document)).status).toBe(404);
  expect((await get('/v1/admin/certificates')).status).toBe(404);
});

test('the repository refuses the actor’s own certificate even if the route check is bypassed', async () => {
  const { verifications, certificates } = await fixture();
  const own = certificates.certificates.get(`${reviewer}:${requirement.id}`)!;
  await expect(verifications.decide(reviewer, own.id!, { decision: 'approve' }, 'certificate')).resolves.toBe('forbidden');
  expect(own.status).toBe('pending');
  expect(verifications.audit).toEqual([]);
});
