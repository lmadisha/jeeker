import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { ACCOUNT_WRITES_PER_MINUTE, AI_DRAFT_LIMIT } from '@jeeker/shared';
import { expect, onTestFinished, test, vi } from 'vitest';

import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakePushAdapter } from '../adapters/push.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { createSystemDb } from '../db';
import { InMemoryDeviceRepository } from '../devices/device.repository.fake';
import { createApiServer, type ApiServerOptions } from '../server';
import { memorySignInAttempts } from './sign-in-attempts';
import { InMemoryUserRepository } from './user.repository.fake';

const systemDatabaseUrl = process.env.TEST_SYSTEM_DATABASE_URL;

function accounts() {
  const id = randomUUID();
  const other = randomUUID();
  const users = new InMemoryUserRepository([id, other].map((each) => ({
    id: each, types: ['client'], adminLevel: null, idVerified: true, hasPayoutAccount: false,
    detailsComplete: true, suspended: false,
  })));
  return { id, users, auth: new FakeAuthAdapter({ alice: id, bob: other }) };
}

const fixedClock = () => 1_000_000;

async function serve(options: ApiServerOptions, token = 'alice') {
  const server = createApiServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (method: string, path: string, body?: object) => fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

const settings = { settings: { notifications: { message: false } } };

test('refuses the write over the limit, and still answers reads', async () => {
  const call = await serve({ ...accounts(), codeLimits: { accountWrites: 1 } });
  expect((await call('GET', '/v1/me')).status).toBe(200);
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(200);
  const refused = await call('PATCH', '/v1/me', settings);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({
    error: { code: 'rate_limited', details: { reason: 'too_many_requests' } },
  });
  expect((await call('GET', '/v1/me')).status).toBe(200);
});

test('one account over the limit does not affect another', async () => {
  // One store and one secret, so only the account can keep the two apart.
  const shared = {
    ...accounts(), signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID(), codeLimits: { accountWrites: 1 },
  };
  const alice = await serve(shared);
  const bob = await serve(shared, 'bob');
  expect((await alice('PATCH', '/v1/me', settings)).status).toBe(200);
  expect((await alice('PATCH', '/v1/me', settings)).status).toBe(429);
  expect((await bob('PATCH', '/v1/me', settings)).status).toBe(200);
});

test('allows ACCOUNT_WRITES_PER_MINUTE changes and refuses the next', async () => {
  const call = await serve({ ...accounts(), now: fixedClock });
  for (let change = 1; change <= ACCOUNT_WRITES_PER_MINUTE; change++) {
    expect((await call('PATCH', '/v1/me', settings)).status).toBe(200);
  }
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(429);
});

test('without the settings for a shared counter, each process counts for itself', async () => {
  const options = { ...accounts(), requireDurableSignInAttempts: true, codeLimits: { accountWrites: 1 } };
  const call = await serve(options);
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(200);
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(429);
  const second = await serve(options);
  expect((await second('PATCH', '/v1/me', settings)).status).toBe(200);
});

test('a counter that fails answers 500 and changes nothing', async () => {
  const { users, auth } = accounts();
  const update = vi.spyOn(users, 'updateSettings');
  const call = await serve({
    users, auth, signInAttempts: { ...memorySignInAttempts(), count: () => Promise.reject(new Error('fixture')) },
  });
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(500);
  expect(update).not.toHaveBeenCalled();
  expect(await (await call('GET', '/v1/me')).json()).toMatchObject({ settings: { notifications: { message: true } } });
});

test('account deletion over the limit deletes nothing', async () => {
  const { id, users, auth } = accounts();
  const storage = new FakeStorageAdapter();
  const begin = vi.spyOn(users, 'beginErasure');
  const call = await serve({ users, auth, storage, now: fixedClock, codeLimits: { accountWrites: 0 } });
  const refused = await call('POST', '/v1/me/delete', { confirm: true });
  expect(refused.status).toBe(429);
  expect(refused.headers.get('Retry-After')).toBe('60');
  expect(begin).not.toHaveBeenCalled();
  expect(await users.findById(id)).not.toBeNull();
});

test('two servers with one store and one secret share the limit for test notifications', async () => {
  const shared = {
    ...accounts(), devices: new InMemoryDeviceRepository(), push: new FakePushAdapter(),
    signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID(), now: fixedClock,
  };
  const first = await serve(shared);
  const second = await serve(shared);
  expect((await first('POST', '/v1/me/devices/test')).status).toBe(200);
  const refused = await second('POST', '/v1/me/devices/test');
  expect(refused.status).toBe(429);
  expect(refused.headers.get('Retry-After')).toBe('60');
});

test('two servers with one store and one secret share the draft limit', async () => {
  const jobs = {
    draftFacts: async () => ({ title: 'Set out tables', category_name: 'Event setup', jobs_completed: 0, rating_avg: null }),
  } as unknown as ApiServerOptions['jobs'];
  const { id, users, auth } = accounts();
  Object.assign((await users.findById(id))!, { types: ['worker'] });
  const shared = {
    users, auth, jobs, signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID(),
  };
  const first = await serve(shared);
  const second = await serve(shared);
  const path = `/v1/jobs/${randomUUID()}/draft-note`;
  for (let index = 0; index < AI_DRAFT_LIMIT; index++) {
    expect((await (index % 2 ? first : second)('POST', path)).status).toBe(200);
  }
  const refused = await first('POST', path);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toMatchObject({ error: { code: 'rate_limited', message: 'Too many draft requests.' } });
});

test.skipIf(!systemDatabaseUrl)('PostgreSQL shares one count across API processes and restarts', async () => {
  const pools = [createSystemDb(systemDatabaseUrl!), createSystemDb(systemDatabaseUrl!), createSystemDb(systemDatabaseUrl!)];
  onTestFinished(async () => { await Promise.all(pools.map((pool) => pool.end())); });
  const shared = {
    ...accounts(), signInAttemptSecret: randomUUID() + randomUUID(), codeLimits: { accountWrites: 4 },
  };
  const first = await serve({ ...shared, systemDb: pools[0] });
  const second = await serve({ ...shared, systemDb: pools[1] });
  const statuses = await Promise.all(Array.from({ length: 10 }, async (_, index) =>
    (await (index % 2 ? first : second)('PATCH', '/v1/me', settings)).status));
  expect(statuses.filter((status) => status === 200)).toHaveLength(4);
  expect(statuses.filter((status) => status === 429)).toHaveLength(6);
  const later = await serve({ ...shared, systemDb: pools[2] });
  expect((await later('PATCH', '/v1/me', settings)).status).toBe(429);
});
