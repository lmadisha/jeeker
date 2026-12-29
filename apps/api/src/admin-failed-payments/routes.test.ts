import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { FailedPayment } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemoryFailedPaymentRepository } from './failed-payment.repository.fake';

const id = '10000000-0000-4000-8000-00000000000a';
const ownId = '10000000-0000-4000-8000-00000000000b';
const root = '/v1/admin/failed-payments';
const actors = ['finance', 'super_admin', 'moderator', 'support', 'client', 'inactive'] as const;

const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

const payment: FailedPayment = {
  kind: 'refund', id, bookingId: id, reference: id, providerEventId: null,
  jobTitle: 'Call +27 11 555 0123 for the lawn', amountCents: 11500, currency: 'ZAR', reason: null,
  attempts: 8, errorCode: 'refund_provider_error', failedAt: '2026-12-12T08:00:00.000Z',
};

async function start(configured = true) {
  const users = new InMemoryUserRepository(actors.map((actor) => ({
    id: actor, adminLevel: actor === 'client' ? null : actor === 'inactive' ? 'finance' : actor,
    types: actor === 'client' ? ['client' as const] : [], idVerified: false, hasPayoutAccount: false,
    suspended: actor === 'inactive', detailsComplete: true,
  })));
  const failedPayments = new InMemoryFailedPaymentRepository(users, [
    { payment, partyIds: ['someone', 'other'] },
    { payment: { ...payment, id: ownId, jobTitle: null, failedAt: '2026-12-13T08:00:00.000Z' }, partyIds: ['finance', 'other'] },
  ]);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(actors.map((actor) => [actor, actor]))),
    users, ...(configured && { failedPayments }),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, actor: string | null = 'finance', method = 'GET', key: string | null = 'key') =>
    fetch(origin + path, {
      method,
      headers: { ...(actor && { Authorization: `Bearer ${actor}` }), ...(key !== null && { 'Idempotency-Key': key }) },
    });
  const retry = (kind: string, target: string, actor = 'finance', key: string | null = 'key') =>
    request(`${root}/${kind}/${target}/retry`, actor, 'POST', key);
  return { request, retry, failedPayments };
}

const codeOf = async (response: Response) => (await response.json() as { error: { code: string } }).error.code;

test('finance and super admins read the list, with phone numbers in the job title hidden', async () => {
  const { request } = await start();
  const response = await request(root);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ payments: [{ ...payment, jobTitle: 'Call ••• for the lawn' }] });
  expect(await (await request(root, 'super_admin')).json()).toMatchObject({ payments: [{ id }, { id: ownId, jobTitle: null }] });
});

test.each([
  ['support', 403], ['moderator', 403], ['client', 403], ['inactive', 403], [null, 401],
] as const)('refuses %s with %i and changes nothing', async (actor, status) => {
  const { request, failedPayments } = await start();
  const asked = [vi.spyOn(failedPayments, 'list'), vi.spyOn(failedPayments, 'retry')];
  expect((await request(root, actor)).status).toBe(status);
  expect((await request(`${root}/refund/${id}/retry`, actor, 'POST')).status).toBe(status);
  // The route refuses by itself, before the database does.
  for (const call of asked) expect(call).not.toHaveBeenCalled();
});

test('a payment is sent again once: the same key is replayed, a new key is told it is not failed', async () => {
  const { request, retry, failedPayments } = await start();
  const first = await retry('refund', id);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ queued: true });
  const again = await retry('refund', id);
  expect(again.status).toBe(200);
  expect(again.headers.get('idempotency-replayed')).toBe('true');
  expect(await again.json()).toEqual({ queued: true });
  // The refund and the payout of one booking have the same ID.
  expect((await retry('payout', id)).headers.get('idempotency-replayed')).toBeNull();
  const second = await retry('refund', id, 'finance', 'another');
  expect(second.status).toBe(409);
  expect(await second.json()).toMatchObject({ error: { code: 'not_failed', message: 'This payment is no longer failed.' } });
  // A refusal is not remembered: the payment may fail again.
  expect((await retry('refund', id, 'finance', 'another')).headers.get('idempotency-replayed')).toBeNull();
  expect(failedPayments.audit).toEqual([expect.objectContaining({
    actorId: 'finance', action: 'refund.retry', targetType: 'refund', targetId: id,
    details: { from: 'failed', to: 'pending', amountCents: 11500, currency: 'ZAR' },
  })]);
  expect(await (await request(root)).json()).toEqual({ payments: [] });
});

test.each([null, '', '  ', 'k'.repeat(256)])('refuses a retry with the key %j', async (key) => {
  const { retry, failedPayments } = await start();
  const response = await retry('refund', id, 'finance', key);
  expect(response.status).toBe(422);
  expect(failedPayments.audit).toEqual([]);
});

test('nobody sends a payment of their own booking', async () => {
  const { retry, failedPayments } = await start();
  const response = await retry('refund', ownId);
  expect(response.status).toBe(403);
  expect(await codeOf(response)).toBe('forbidden');
  expect(failedPayments.audit).toEqual([]);
});

test.each([
  ['booking', id, 0], ['refund', 'not-a-uuid', 0], ['refund', '10000000-0000-4000-8000-0000000000ff', 1], ['payout', id, 1],
])('%s %s is not found, after asking the database %i times', async (kind, target, times) => {
  const { retry, failedPayments } = await start();
  const asked = vi.spyOn(failedPayments, 'retry');
  const response = await retry(kind, target);
  expect(response.status).toBe(404);
  expect(await codeOf(response)).toBe('not_found');
  expect(asked).toHaveBeenCalledTimes(times);
  expect(failedPayments.audit).toEqual([]);
});

test('an ID in capital letters is the same payment', async () => {
  const { retry, failedPayments } = await start();
  expect((await retry('refund', id.toUpperCase())).status).toBe(200);
  expect(failedPayments.audit).toMatchObject([{ targetId: id }]);
});

test.each([
  [root, 'POST', 'GET'], [`${root}/refund/${id}/retry`, 'GET', 'POST'],
])('%s refuses %s', async (path, method, allowed) => {
  const { request } = await start();
  const response = await request(path, 'finance', method);
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe(allowed);
});

test('answers 503 without a repository', async () => {
  const { request, retry } = await start(false);
  for (const response of [await request(root), await retry('refund', id)]) {
    expect(response.status).toBe(503);
    expect(await codeOf(response)).toBe('failed_payments_unavailable');
  }
});
