import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { SUPPORT_MESSAGE_MAX_LENGTH, type SupportRequest } from '@jeeker/shared';
import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemorySupportRequestRepository } from './support-request.repository.fake';

const submissions = '/v1/support-requests';
const mine = `${submissions}/mine`;
const queue = '/v1/admin/support-requests';
const bookingId = '10000000-0000-4000-8000-000000000001';
const message = { category: 'account', message: ' Please help me update my account. ' };
const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function setup() {
  const actors: (Pick<UserAccount, 'id' | 'types'> & Partial<Pick<UserAccount, 'adminLevel' | 'suspended'>>)[] = [
    { id: 'client', types: ['client'] },
    { id: 'worker', types: ['worker'] },
    { id: 'newcomer', types: [] },
    { id: 'support', types: [], adminLevel: 'support' },
    { id: 'moderator', types: [], adminLevel: 'moderator' },
    { id: 'finance', types: [], adminLevel: 'finance' },
    { id: 'super-admin', types: [], adminLevel: 'super_admin' },
    { id: 'suspended', types: ['client'], adminLevel: 'moderator', suspended: true },
  ];
  const accounts: UserAccount[] = actors.map((actor) => ({
    adminLevel: null,
    suspended: false,
    idVerified: false,
    hasPayoutAccount: false,
    detailsComplete: false,
    ...actor,
  }));
  const users = new InMemoryUserRepository(accounts);
  const server = createApiServer({
    users,
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map(({ id }) => [id, id]))),
    supportRequests: new InMemorySupportRequestRepository(new Map([[bookingId, ['client', 'worker']]])),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  const listening = once(server, 'listening');
  let sequence = 0;

  async function call(method: string, path: string, actor: string, body?: unknown, key = String(++sequence)) {
    await listening;
    return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method,
      headers: {
        ...(actor && { Authorization: `Bearer ${actor}` }),
        ...(key && method === 'POST' && { 'Idempotency-Key': key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function submit(actor = 'client', key?: string) {
    const result = await call('POST', submissions, actor, message, key);
    expect(result.status).toBe(201);
    return ((await result.json()) as { request: SupportRequest }).request;
  }

  return { call, submit };
}

test('unverified users and users without a selected role can submit and read their own requests', async () => {
  const { call, submit } = setup();
  const request = await submit();
  const newcomer = await submit('newcomer');
  expect(request).toMatchObject({
    userId: 'client', category: 'account', message: message.message.trim(), bookingId: null,
    status: 'open', closedAt: null, closedBy: null, createdAt: expect.any(String),
  });
  const own = await call('GET', mine, 'client');
  expect(own.status).toBe(200);
  expect(own.headers.get('Cache-Control')).toBe('no-store');
  await expect(own.json()).resolves.toEqual({ requests: [request] });
  await expect((await call('GET', mine, 'newcomer')).json()).resolves.toEqual({ requests: [newcomer] });
  await expect((await call('GET', mine, 'worker')).json()).resolves.toEqual({ requests: [] });
  expect((await call('POST', submissions, '', message)).status).toBe(401);
  expect((await call('POST', submissions, 'suspended', message)).status).toBe(403);
});

test('validates request fields and rejects a missing Idempotency-Key', async () => {
  const { call } = setup();
  const inputs = [
    ['category', { ...message, category: 'unknown' }],
    ['message', { ...message, message: 42 }],
    ['message', { ...message, message: ' \n ' }],
    ['message', { ...message, message: 'x'.repeat(SUPPORT_MESSAGE_MAX_LENGTH + 1) }],
    ['message', { ...message, message: 'hello\u0000' }],
    ['bookingId', { ...message, bookingId: 'bad-id' }],
  ] as const;

  for (const [field, body] of inputs) {
    const response = await call('POST', submissions, 'client', body);
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'validation_failed', details: { field } },
    });
  }
  expect((await call('POST', submissions, 'client', { ...message, userId: 'worker' })).status).toBe(422);
  expect((await call('POST', submissions, 'client', message, '')).status).toBe(422);
  await expect((await call('GET', mine, 'client')).json()).resolves.toEqual({ requests: [] });
  const atLimit = await call('POST', submissions, 'client', {
    ...message, message: '🙂'.repeat(SUPPORT_MESSAGE_MAX_LENGTH),
  });
  expect(atLimit.status).toBe(201);
});

test('concurrent retries return the original request and changing its payload conflicts', async () => {
  const { call } = setup();
  const responses = await Promise.all([
    call('POST', submissions, 'client', message, 'same'),
    call('POST', submissions, 'client', message, 'same'),
  ]);
  expect(responses.map((response) => response.status)).toEqual([201, 201]);
  expect(responses.map((response) => response.headers.get('Idempotency-Replayed'))).toContain('true');
  const first = (await responses[0]!.json()) as { request: SupportRequest };
  const second: unknown = await responses[1]!.json();
  expect(second).toEqual(first);
  const conflict = await call('POST', submissions, 'client', { ...message, category: 'safety' }, 'same');
  expect(conflict.status).toBe(409);
  await expect((await call('GET', mine, 'client')).json()).resolves.toEqual({ requests: [first.request] });
});

test('accepts a booking reference only from a party to that booking', async () => {
  const { call } = setup();
  const body = { ...message, category: 'booking', bookingId };
  const foreign = await call('POST', submissions, 'newcomer', body);
  expect(foreign.status).toBe(404);
  await expect(foreign.json()).resolves.toMatchObject({ error: { code: 'not_found' } });
  const accepted = await call('POST', submissions, 'worker', body);
  expect(accepted.status).toBe(201);
  await expect(accepted.json()).resolves.toMatchObject({ request: { bookingId, userId: 'worker' } });
});

test('staff close a request once and the admin queue lists open requests first', async () => {
  const { call, submit } = setup();
  const first = await submit('client', 'submit');
  const second = await submit('worker');
  const close = `${queue}/${first.id}/close`;
  for (const actor of ['worker', 'finance', 'suspended']) {
    expect((await call('GET', queue, actor)).status).toBe(403);
    expect((await call('POST', close, actor, {})).status).toBe(403);
  }
  expect((await call('POST', close, 'moderator', {}, '')).status).toBe(422);
  expect((await call('POST', `${queue}/10000000-0000-4000-8000-000000000009/close`, 'moderator', {})).status).toBe(404);

  const closed = await call('POST', close, 'support', {}, 'close');
  expect(closed.status).toBe(200);
  const body = (await closed.json()) as { request: SupportRequest };
  expect(body.request).toMatchObject({ id: first.id, status: 'closed', closedAt: expect.any(String), closedBy: 'support' });
  const replay = await call('POST', close, 'support', {}, 'close');
  expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
  await expect(replay.json()).resolves.toEqual(body);
  const alreadyClosed = await call('POST', close, 'moderator', {});
  expect(alreadyClosed.status).toBe(200);
  await expect(alreadyClosed.json()).resolves.toEqual(body);

  const list = await call('GET', queue, 'super-admin');
  expect(list.status).toBe(200);
  expect(list.headers.get('Cache-Control')).toBe('no-store');
  await expect(list.json()).resolves.toEqual({ requests: [second, body.request] });
  await expect((await call('GET', mine, 'client')).json()).resolves.toEqual({ requests: [body.request] });
  expect(await submit('client', 'submit')).toEqual(first);
});

test('staff cannot close requests they submitted', async () => {
  const { call, submit } = setup();
  const own = await submit('support');
  expect((await call('POST', `${queue}/${own.id}/close`, 'support', {})).status).toBe(403);
  await expect((await call('GET', mine, 'support')).json()).resolves.toEqual({ requests: [own] });
});
