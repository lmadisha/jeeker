import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { AdminDisputeDetailResponse } from '@jeeker/shared';
import { afterEach, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { disputePhotoPrefix } from '../bookings/dispute-evidence';
import { createApiServer } from '../server';
import { InMemoryAdminDisputeRepository } from './dispute.repository.fake';

const id = '10000000-0000-4000-8000-000000000001';
const secondId = '10000000-0000-4000-8000-000000000002';
const root = '/v1/admin/disputes';

const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function start() {
  const users = new InMemoryUserRepository((['finance', 'super_admin', 'moderator', 'support', 'party', 'inactive'] as const).map((actor) => ({
    id: actor, adminLevel: actor === 'party' || actor === 'inactive' ? 'finance' : actor,
    types: [], idVerified: false, hasPayoutAccount: false, suspended: actor === 'inactive',
    detailsComplete: true, firstName: actor,
  })));
  const createdAt = '2026-12-12T08:00:00Z';
  const detail = {
    id, createdAt, reason: 'The work is incomplete.', raisedBy: 'party',
    proofKeys: [`bookings/${id}/proof/${secondId}.jpg`],
    evidenceKeys: [`${disputePhotoPrefix('party', id)}${id}.jpg`, 'id-documents/private.jpg'],
    booking: {
      id, title: 'Mow the lawn', status: 'disputed' as const, startsAt: createdAt, fundedAt: createdAt,
      markedDoneAt: null, priceCents: 10000, feeCents: 1500, currency: 'ZAR',
      clientFirstName: 'Ari', workerFirstName: 'Sam',
    },
    messages: [{ id, sender: 'worker' as const, body: 'I finished the front lawn. Call +27 11 555 0123.', createdAt }],
    ledger: [{ id, type: 'hold' as const, amountCents: 11500, currency: 'ZAR', createdAt }],
    resolution: null,
  };
  const disputes = new InMemoryAdminDisputeRepository(users, [
    { detail: { ...detail, id: secondId, createdAt: '2026-12-12T09:00:00Z' }, partyIds: ['other', 'worker'] },
    { detail, partyIds: ['party', 'worker'] },
  ]);
  const auth = new FakeAuthAdapter(Object.fromEntries((['finance', 'super_admin', 'moderator', 'support', 'party', 'inactive']).map((actor) => [actor, actor])));
  const storage = new FakeStorageAdapter();
  await storage.put(detail.evidenceKeys[0]!, new Uint8Array([1]), 'image/jpeg');
  const server = createApiServer({ auth, users, adminDisputes: disputes, storage }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, actor = 'finance', body?: object, key: string | null = 'key') =>
    fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${actor}`, ...(key ? { 'Idempotency-Key': key } : {}) },
      body: body && JSON.stringify(body),
    });
  return { request, disputes };
}

test('finance reads the oldest open disputes first and can review evidence, chat and the hold', async () => {
  const { request } = await start();
  const list = await request(root);
  expect(list.status).toBe(200);
  expect(await list.json()).toMatchObject({ disputes: [{ id }, { id: secondId }] });
  const detail = await request(`${root}/${id}`, 'super_admin');
  expect(detail.status).toBe(200);
  const body = await detail.json() as AdminDisputeDetailResponse;
  expect(body).toMatchObject({ dispute: {
    booking: { clientFirstName: 'Ari', workerFirstName: 'Sam' },
    messages: [{ sender: 'worker', body: 'I finished the front lawn. Call •••.' }],
    evidence: [{ url: expect.any(String) }, { url: expect.any(String) }],
    ledger: [{ type: 'hold', amountCents: 11500 }],
  } });
  expect(body.dispute).not.toHaveProperty('evidenceKeys');
  expect(JSON.stringify(body)).not.toMatch(/phone|555 0123/i);
});

test.each([
  [{ decision: 'release' }, 'completed', 0, 10000, 1500],
  [{ decision: 'refund' }, 'refunded', 11500, 0, 0],
  [{ decision: 'split', workerCents: 3501 }, 'refunded', 6499, 3501, 1500],
] as const)('%j settles the hold once and replays the same decision', async (input, status, refund, worker, fee) => {
  const { request, disputes } = await start();
  const path = `${root}/${id}/resolve`;
  const response = await request(path, 'finance', input);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ resolution: {
    decision: input.decision, bookingStatus: status, clientRefundCents: refund,
    workerPayoutCents: worker, platformFeeCents: fee,
  } });
  expect((await request(path, 'finance', input)).headers.get('Idempotency-Replayed')).toBe('true');
  expect((await request(path, 'finance', input, 'new-key')).status).toBe(200);
  expect((await request(path, 'super_admin', input)).status).toBe(409);
  expect(disputes.audit).toHaveLength(1);
  const detail = await (await request(`${root}/${id}`)).json() as AdminDisputeDetailResponse;
  expect(detail.dispute.ledger.reduce((sum: number, row: { type: string; amountCents: number }) =>
    sum + (row.type === 'hold' ? row.amountCents : -row.amountCents), 0)).toBe(0);
  expect(await (await request(root)).json()).toMatchObject({ disputes: [{ id: secondId }] });
});

test('requires finance, avoids conflicts of interest and validates input before settlement', async () => {
  const { request, disputes } = await start();
  const path = `${root}/${id}/resolve`;
  for (const actor of ['moderator', 'support', 'inactive', 'party']) {
    expect((await request(`${root}/${id}`, actor)).status).toBe(403);
    expect((await request(path, actor, { decision: 'release' })).status).toBe(403);
  }
  for (const workerCents of [undefined, 0, 1.5, 10000, Number.MAX_SAFE_INTEGER + 1]) {
    expect((await request(path, 'finance', { decision: 'split', workerCents })).status).toBe(422);
  }
  expect((await request(path, 'finance', { decision: 'refund', workerCents: 20 })).status).toBe(422);
  expect((await request(path, 'finance', { decision: 'refund' }, null)).status).toBe(422);
  expect((await request(`${root}/missing`)).status).toBe(404);
  expect(disputes.audit).toHaveLength(0);
});
