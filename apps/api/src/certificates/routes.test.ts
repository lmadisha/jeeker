import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { ID_DOCUMENT_MAX_BYTES, type CertificatesResponse, type IdDocument } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { anotherJpeg, expectNoUploadMetadata, jpeg, jpegSegment, jpegWithMetadata } from '../testing/uploads';
import { expectPrivateUploadFailure } from '../id-documents/private-upload.test-helper';
import { InMemoryCertificateRepository } from './certificate.repository.fake';

const marker = 'synthetic certificate image marker';
const image = Buffer.concat([jpeg.subarray(0, 20), jpegSegment(0xe2, Buffer.from(`ICC_PROFILE\0\x01\x01${marker}`)), jpeg.subarray(20)]);
const worker: UserAccount = {
  id: 'worker', types: ['worker'], idVerified: false, hasPayoutAccount: false,
  adminLevel: null, suspended: false, detailsComplete: true,
};
const category = { id: 'event', name: 'Event setup', needs_review: false };
const requirement = { id: '00000000-0000-4000-8000-000000000001', name: 'Safety certificate', categoryId: category.id, isActive: true };
const hidden = { ...requirement, id: '00000000-0000-4000-8000-000000000002', isActive: false };
const unrelated = { ...requirement, id: '00000000-0000-4000-8000-000000000003', categoryId: 'other-category' };
const alsoEligible = { ...requirement, id: '00000000-0000-4000-8000-000000000004' };
const summary = { id: requirement.id, name: requirement.name, categoryName: category.name };
const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  vi.restoreAllMocks();
});

async function fixture(current?: IdDocument) {
  const offerings = new InMemoryOfferingRepository([category]);
  for (const id of ['worker', 'other']) {
    await offerings.save(id, category.id, {
      rate_cents: null, currency: 'ZAR', base_location: { lat: -33, lng: 18 },
      max_distance_km: 25, availability: { days: [] }, is_active: false,
    });
  }
  const records = new Map<string, IdDocument>();
  if (current) records.set('worker:' + requirement.id, current);
  const certificates = new InMemoryCertificateRepository(offerings, [requirement, hidden, unrelated, alsoEligible], records);
  const storage = new FakeStorageAdapter();
  const server = createApiServer({
    auth: new FakeAuthAdapter({ worker: 'worker', other: 'other', client: 'client', suspended: 'suspended' }),
    users: new InMemoryUserRepository([
      worker, { ...worker, id: 'other' }, { ...worker, id: 'client', types: ['client'] },
      { ...worker, id: 'suspended', suspended: true },
    ]),
    certificates, storage,
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/me/certificates`;

  async function call({ token = 'worker', method = 'GET', key, id = requirement.id, bytes = image, type = 'image/jpeg' }:
    { token?: string; method?: string; key?: string; id?: string; bytes?: Uint8Array<ArrayBuffer>; type?: string } = {}) {
    const response = await fetch(method === 'PUT' ? `${url}/${id}` : url, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key && { 'Idempotency-Key': key }),
        ...(method === 'PUT' && { 'Content-Type': type }),
      },
      ...(method === 'PUT' && { body: bytes }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as Partial<CertificatesResponse> & { error?: { code: string } } };
  }
  return { storage, call, certificates };
}

test('lists matching active requirements and uploads pending status only, with same-key replay', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  const sign = vi.spyOn(storage, 'signedReadUrl');
  const submit = { method: 'PUT', key: 'submit' };
  const empty = { requirements: [
    { ...summary, certificate: null },
    { ...summary, id: alsoEligible.id, certificate: null },
  ] };
  const initial = await call();
  expect(initial.headers.get('cache-control')).toBe('no-store');
  expect(initial.body).toEqual(empty);
  const results = await Promise.all([call(submit), call(submit)]);
  const certificate = { status: 'pending', submittedAt: expect.any(String), rejectionReason: null };
  expect(results.map(({ status }) => status)).toEqual([201, 201]);
  expect(results[0]?.body).toEqual({ certificate });
  expect(results[1]?.body).toEqual(results[0]?.body);
  expect(results.some(({ headers }) => headers.get('Idempotency-Replayed') === 'true')).toBe(true);
  expect((await call()).body.requirements?.[0]).toEqual({ ...summary, certificate });
  expect((await call({ token: 'other' })).body).toEqual(empty);
  expect((await call({ ...submit, key: 'fresh' })).body.error?.code).toBe('certificate_pending');
  expect((await call({ ...submit, id: alsoEligible.id })).body.error?.code).toBe('idempotency_conflict');
  expect((await call({ ...submit, bytes: anotherJpeg })).body.error?.code).toBe('idempotency_conflict');
  expect(put).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^certificates\/worker\/[\w-]+$/), expect.any(Uint8Array), 'image/jpeg');
  expect(sign).not.toHaveBeenCalled();
});

test('stores a certificate without its recorded metadata', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  expect((await call({ method: 'PUT', key: 'submit', bytes: jpegWithMetadata() })).status).toBe(201);
  expect(put).toHaveBeenCalledOnce();
  expectNoUploadMetadata(put.mock.calls[0]![1]);
});

test('rejects unauthorized accounts, ineligible requirements and invalid uploads without storing', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  const submit = { method: 'PUT', key: 'submit' };
  expect((await call({ token: '' })).status).toBe(401);
  for (const token of ['client', 'suspended']) {
    expect((await call({ token })).status).toBe(403);
    expect((await call({ ...submit, token, key: undefined })).status).toBe(403);
  }
  for (const id of ['missing', hidden.id, unrelated.id, '00000000-0000-4000-8000-000000000099']) {
    expect((await call({ ...submit, id })).status).toBe(404);
  }
  expect((await call({ method: 'PUT' })).status).toBe(422);
  expect((await call({ ...submit, type: 'image/png' })).status).toBe(415);
  expect((await call({ ...submit, bytes: new Uint8Array(ID_DOCUMENT_MAX_BYTES + 1) })).status).toBe(413);
  expect(put).not.toHaveBeenCalled();
});

test('allows resubmission after rejection and refuses a replacement after approval', async () => {
  const rejected = { status: 'rejected', submittedAt: new Date().toISOString(), rejectionReason: 'Unreadable.' } as const;
  const { call } = await fixture(rejected);
  expect((await call()).body.requirements?.[0]).toEqual({ ...summary, certificate: rejected });
  const results = await Promise.all([call({ method: 'PUT', key: 'a' }), call({ method: 'PUT', key: 'b' })]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);

  const approved = await fixture({ ...rejected, status: 'approved', rejectionReason: null });
  const result = await approved.call({ method: 'PUT', key: 'replace' });
  expect(result.status).toBe(409);
  expect(result.body.error?.code).toBe('certificate_approved');
});

test('failed storage is private and the same image and key can be retried', async () => {
  const { call, storage } = await fixture();
  const submit = { method: 'PUT', key: 'submit' };
  await expectPrivateUploadFailure(storage, 'certificates/worker/', marker, async () => {
    const failure = await call(submit);
    expect(failure.status).toBe(500);
    expect((await call()).body.requirements?.[0]?.certificate).toBeNull();
    expect((await call(submit)).status).toBe(201);
    return failure.body;
  });
});
