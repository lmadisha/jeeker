import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { format } from 'node:util';

import { PROFILE_PHOTO_MAX_BYTES, type IdDocument } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { createApiServer, type ApiServerOptions } from '../server';
import { InMemoryIdDocumentRepository } from './id-document.repository.fake';

const image = Uint8Array.from([255, 216, 255, ...Buffer.from('synthetic private image marker')]);
const owner: UserAccount = {
  id: 'owner', types: ['worker'], idVerified: false, hasPayoutAccount: false,
  adminLevel: null, suspended: false, detailsComplete: true,
};
const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  vi.restoreAllMocks();
});

async function fixture(overrides: Partial<ApiServerOptions> = {}) {
  const storage = new FakeStorageAdapter();
  const idDocuments = new InMemoryIdDocumentRepository();
  const server = createApiServer({
    auth: new FakeAuthAdapter({ owner: owner.id, other: 'other', verified: 'verified', suspended: 'suspended' }),
    users: new InMemoryUserRepository([
      owner, { ...owner, id: 'other' }, { ...owner, id: 'verified', idVerified: true },
      { ...owner, id: 'suspended', suspended: true },
    ]),
    idDocuments, storage, ...overrides,
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/me/id-document`;
  async function call(token: string, method = 'GET', key?: string, bytes = image, type = 'image/jpeg') {
    const response = await fetch(url, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key && { 'Idempotency-Key': key }),
        ...(method === 'PUT' && { 'Content-Type': type }),
      },
      ...(method === 'PUT' && { body: bytes }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as { idDocument?: IdDocument | null; error?: { code: string } } };
  }
  return { storage, call };
}

test('uploads once, returns only status and gives each owner their own status', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  const sign = vi.spyOn(storage, 'signedReadUrl');
  expect((await call('owner')).body).toEqual({ idDocument: null });
  const [first, replay] = await Promise.all([
    call('owner', 'PUT', 'submit'), call('owner', 'PUT', 'submit'),
  ]);
  expect(first.status).toBe(201);
  expect(first.body).toEqual({
    idDocument: { status: 'pending', submittedAt: expect.any(String), rejectionReason: null },
  });
  expect(replay.body).toEqual(first.body);
  expect([first, replay].some((result) => result.headers.get('Idempotency-Replayed') === 'true')).toBe(true);
  expect(put).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^id-documents\/owner\/[\w-]+$/), expect.any(Uint8Array), 'image/jpeg');
  expect(sign).not.toHaveBeenCalled();
  expect((await call('owner')).body).toEqual(first.body);
  expect((await call('other')).body).toEqual({ idDocument: null });
  expect((await call('owner', 'PUT', 'other-key')).body.error?.code).toBe('id_document_pending');
  expect((await call('owner', 'PUT', 'submit', Uint8Array.from([255, 216, 255, 0]))).body.error?.code).toBe('idempotency_conflict');
});

test('checks permission, verification, idempotency and image rules before storing', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  expect((await call('')).status).toBe(401);
  const read = await call('suspended');
  expect(read.status).toBe(403);
  expect(read.body.error?.code).toBe('permission_denied');
  expect((await call('suspended', 'PUT', 'submit')).status).toBe(403);
  expect((await call('verified', 'PUT', 'submit')).body.error?.code).toBe('already_verified');
  expect((await call('owner', 'PUT')).status).toBe(422);
  expect((await call('owner', 'PUT', 'submit', image, 'image/png')).status).toBe(415);
  expect((await call('owner', 'PUT', 'submit', new Uint8Array(PROFILE_PHOTO_MAX_BYTES + 1))).status).toBe(413);
  expect(put).not.toHaveBeenCalled();
});

test('two different keys racing only store one object', async () => {
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  const results = await Promise.all([call('owner', 'PUT', 'a'), call('owner', 'PUT', 'b')]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(put).toHaveBeenCalledOnce();
});

test('upload logs and failure response omit the path, bytes and link; failed uploads can retry', async () => {
  const logs = [
    vi.spyOn(console, 'error'), vi.spyOn(console, 'log'),
    vi.spyOn(console, 'warn'), vi.spyOn(console, 'info'), vi.spyOn(console, 'debug'),
  ].map((log) => log.mockImplementation(() => undefined));
  const { call, storage } = await fixture();
  const put = vi.spyOn(storage, 'put');
  const remove = vi.spyOn(storage, 'delete');
  const link = 'https://fake-storage.invalid/private-id';
  put.mockImplementationOnce(async (path) => {
    throw new Error(`${path} ${link} ${Buffer.from(image)}`);
  });
  const failure = await call('owner', 'PUT', 'submit');
  expect(failure.status).toBe(500);
  expect(remove).not.toHaveBeenCalled();
  expect((await call('owner')).body).toEqual({ idDocument: null });
  expect((await call('owner', 'PUT', 'submit')).status).toBe(201);
  const output = [JSON.stringify(failure.body), ...logs.flatMap((log) => log.mock.calls.map((args) => format(args[0], ...args.slice(1))))].join('\n');
  expect(output).not.toContain('id-documents/');
  expect(output).not.toContain(link);
  expect(output).not.toContain('synthetic private image marker');
});

test('shows the rejection reason and stores a fresh object on resubmission', async () => {
  const documents = new Map<string, IdDocument>();
  const { call, storage } = await fixture({ idDocuments: new InMemoryIdDocumentRepository(documents) });
  const put = vi.spyOn(storage, 'put');
  const first = await call('owner', 'PUT', 'first');
  const rejected: IdDocument = { status: 'rejected', submittedAt: first.body.idDocument!.submittedAt, rejectionReason: 'Photo was blurry.' };
  documents.set(owner.id, rejected);
  expect((await call('owner')).body).toEqual({ idDocument: rejected });
  expect((await call('owner', 'PUT', 'again')).status).toBe(201);
  expect(put).toHaveBeenCalledTimes(2);
  expect(put.mock.calls[0]?.[0]).not.toEqual(put.mock.calls[1]?.[0]);
});
