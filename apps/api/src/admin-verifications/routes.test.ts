import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { VerificationImageResponse } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminVerificationRepository } from './verification.repository.fake';

const owner = '10000000-0000-4000-8000-000000000001';
const reviewer = '10000000-0000-4000-8000-000000000002';
const support = '10000000-0000-4000-8000-000000000003';
const other = '10000000-0000-4000-8000-000000000004';
const suspended = '10000000-0000-4000-8000-000000000005';
const superAdmin = '10000000-0000-4000-8000-000000000006';
const queue = '/v1/admin/verifications';
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  servers.splice(0).forEach((server) => server.close());
  vi.restoreAllMocks();
});

async function fixture() {
  const accounts: UserAccount[] = [owner, reviewer, support, other, suspended, superAdmin].map((id) => ({
    id, types: id === owner || id === other ? ['worker'] : [],
    adminLevel: id === reviewer || id === suspended ? 'moderator' :
      id === support ? 'support' : id === superAdmin ? 'super_admin' : null,
    idVerified: false, hasPayoutAccount: false, suspended: id === suspended, detailsComplete: true,
    firstName: id === owner ? 'Ari' : 'Sam',
  }));
  const users = new InMemoryUserRepository(accounts);
  const documents = new InMemoryIdDocumentRepository();
  const path = `id-documents/${owner}/private-fixture`;
  await documents.submit(owner, path, async () => {});
  await documents.submit(other, `id-documents/${other}/private-fixture`, async () => {});
  await documents.submit(reviewer, `id-documents/${reviewer}/private-fixture`, async () => {});
  documents.records.get(owner)!.submittedAt = '2026-12-12T08:00:00.000Z';
  documents.records.get(other)!.submittedAt = '2026-12-12T09:00:00.000Z';
  const id = documents.records.get(owner)!.id;
  const storage = new FakeStorageAdapter();
  const notifications = new InMemoryNotificationRepository();
  const verifications = new InMemoryAdminVerificationRepository(documents, users, notifications);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users, storage, idDocuments: documents, adminVerifications: verifications, notifications,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  function get(url: string, actor = reviewer) {
    return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${url}`, {
      headers: { Authorization: `Bearer ${actor}` },
    });
  }
  function decide(input: unknown, key: string | null = 'decision', actor = reviewer, document = id) {
    return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${queue}/${document}/decision`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(input),
    });
  }
  return { id, path, get, decide, storage, documents, verifications, notifications };
}

test('lists pending submissions oldest first without exposing paths or the reviewer’s own document', async () => {
  const { id, get, documents } = await fixture();
  const response = await get(queue);
  expect(response.headers.get('cache-control')).toBe('no-store');
  await expect(response.json()).resolves.toEqual({ verifications: [
    { id, kind: 'id_document', userId: owner, firstName: 'Ari', submittedAt: '2026-12-12T08:00:00.000Z' },
    { id: documents.records.get(other)!.id, kind: 'id_document', userId: other, firstName: 'Sam', submittedAt: '2026-12-12T09:00:00.000Z' },
  ] });
  expect((await get(queue, superAdmin)).status).toBe(200);
});

test.each([owner, support, suspended])('refuses queue, image and decision access for %s', async (actor) => {
  const { id, get, decide } = await fixture();
  expect((await get(queue, actor)).status).toBe(403);
  expect((await get(`${queue}/${id}/image`, actor)).status).toBe(403);
  expect((await decide({ decision: 'approve' }, 'key', actor)).status).toBe(403);
});

test('signs an image link for five minutes and redacts storage failures', async () => {
  const { id, path, get, storage } = await fixture();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const secret = 'https://fixture.invalid/?signed=private';
  const sign = vi.spyOn(storage, 'signedReadUrl')
    .mockResolvedValueOnce(secret).mockRejectedValueOnce(new Error(`${path} ${secret}`));
  const before = Date.now();
  const response = await get(`${queue}/${id}/image`);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body = (await response.json()) as VerificationImageResponse;
  expect(body.url).toBe(secret);
  expect(Date.parse(body.expiresAt)).toBeGreaterThanOrEqual(before + 300_000);
  expect(Date.parse(body.expiresAt)).toBeLessThanOrEqual(Date.now() + 300_000);
  expect(sign).toHaveBeenCalledWith(path, 300);
  const failure = await get(`${queue}/${id}/image`);
  expect(failure.status).toBe(500);
  const reported = JSON.stringify([await failure.text(), log.mock.calls, error.mock.calls, warn.mock.calls]);
  expect(reported).not.toContain(path);
  expect(reported).not.toContain(secret);
});

test('approves once, raises the account to level 2 and removes the item from the queue', async () => {
  const { id, get, decide, verifications, notifications } = await fixture();
  const results = await Promise.all([decide({ decision: 'approve' }), decide({ decision: 'approve' })]);
  for (const response of results) {
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ verification: { id, status: 'approved' } });
  }
  expect(results.filter((response) => response.headers.has('idempotency-replayed'))).toHaveLength(1);
  // The same decider repeating the same outcome on a new key is a retry, not a conflict.
  const again = await decide({ decision: 'approve' }, 'another');
  expect(again.status).toBe(200);
  await expect(again.json()).resolves.toEqual({ verification: { id, status: 'approved' } });
  expect(verifications.audit).toHaveLength(1);
  expect(notifications.rows).toHaveLength(1);
  expect((await decide({ decision: 'reject', reason: 'Late' }, 'third')).status).toBe(409);
  expect((await decide({ decision: 'approve' }, 'fourth', superAdmin)).status).toBe(409);
  await expect((await get('/v1/me', owner)).json()).resolves.toMatchObject({ level: 2 });
  await expect((await get(queue)).json()).resolves.toMatchObject({ verifications: [{ userId: other }] });
  expect(verifications.audit).toMatchObject([{ actorId: reviewer, action: 'id_document.approve', targetType: 'id_document', targetId: id, details: {} }]);
  expect(notifications.rows).toMatchObject([{ user_id: owner, kind: 'id_document_approved', path: '/verify-id', params: {} }]);
});

test('concurrent decisions with different keys change the document only once', async () => {
  const { decide, verifications } = await fixture();
  const results = await Promise.all([decide({ decision: 'approve' }), decide({ decision: 'reject', reason: 'Unreadable' }, 'other', superAdmin)]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(verifications.audit).toHaveLength(1);
});

test('requires a valid key and reason, then stores the rejection without verifying the owner', async () => {
  const { id, decide, get, verifications, notifications } = await fixture();
  expect((await decide({ decision: 'approve' }, null)).status).toBe(422);
  for (const reason of [undefined, ' ', 'x'.repeat(501)]) {
    expect((await decide({ decision: 'reject', reason })).status).toBe(422);
  }
  expect((await decide({ decision: 'reject', reason: '  Unreadable  ' })).status).toBe(200);
  await expect((await get('/v1/me/id-document', owner)).json()).resolves.toMatchObject({
    idDocument: { status: 'rejected', rejectionReason: 'Unreadable' },
  });
  await expect((await get('/v1/me', owner)).json()).resolves.toMatchObject({ level: 1 });
  expect(verifications.audit).toMatchObject([{ actorId: reviewer, action: 'id_document.reject', targetType: 'id_document', targetId: id, details: { reason: 'Unreadable' } }]);
  expect(notifications.rows).toMatchObject([{ user_id: owner, kind: 'id_document_rejected', path: '/verify-id', params: {} }]);
});

test('refuses self-review and returns 404 for unknown documents', async () => {
  const { get, decide, documents } = await fixture();
  const self = documents.records.get(reviewer)!.id;
  const missing = '10000000-0000-4000-8000-000000000099';
  expect((await get(`${queue}/${self}/image`)).status).toBe(403);
  expect((await decide({ decision: 'approve' }, 'self', reviewer, self)).status).toBe(403);
  expect((await get(`${queue}/${missing}/image`)).status).toBe(404);
  expect((await decide({ decision: 'approve' }, 'missing', reviewer, missing)).status).toBe(404);
});

test('the repository refuses the actor’s own document even if the route check is bypassed', async () => {
  const { verifications, documents } = await fixture();
  const own = documents.records.get(reviewer)!.id!;
  await expect(verifications.decide(reviewer, own, { decision: 'approve' })).resolves.toBe('forbidden');
  expect(documents.records.get(reviewer)!.status).toBe('pending');
  expect(verifications.audit).toEqual([]);
});
