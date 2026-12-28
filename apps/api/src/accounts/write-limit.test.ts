import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { AI_DRAFT_LIMIT } from '@jeeker/shared';
import { expect, onTestFinished, test, vi } from 'vitest';

import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakePushAdapter } from '../adapters/push.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { createSystemDb } from '../db';
import { InMemoryDeviceRepository } from '../devices/device.repository.fake';
import { JobService } from '../jobs/job.service';
import { createApiServer, type ApiServerOptions } from '../server';
import { memorySignInAttempts } from './sign-in-attempts';
import { InMemoryUserRepository } from './user.repository.fake';

const systemDatabaseUrl = process.env.TEST_SYSTEM_DATABASE_URL;

function accounts() {
  const id = randomUUID();
  const users = new InMemoryUserRepository([{
    id, types: ['client'], adminLevel: null, idVerified: true, hasPayoutAccount: false,
    detailsComplete: true, suspended: false,
  }]);
  return { id, users, auth: new FakeAuthAdapter({ alice: id }) };
}

async function serve(options: ApiServerOptions) {
  const server = createApiServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (method: string, path: string, body?: object) => fetch(base + path, {
    method,
    headers: { Authorization: 'Bearer alice', 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json' },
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

test('without the settings for a shared counter, each process counts for itself', async () => {
  const call = await serve({ ...accounts(), requireDurableSignInAttempts: true, codeLimits: { accountWrites: 1 } });
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(200);
  expect((await call('PATCH', '/v1/me', settings)).status).toBe(429);
});

test('account deletion over the limit deletes nothing', async () => {
  const { id, users, auth } = accounts();
  const storage = new FakeStorageAdapter();
  const begin = vi.spyOn(users, 'beginErasure');
  const call = await serve({ users, auth, storage, codeLimits: { accountWrites: 0 } });
  const refused = await call('POST', '/v1/me/delete', { confirm: true });
  expect(refused.status).toBe(429);
  expect(refused.headers.get('Retry-After')).toBe('60');
  expect(begin).not.toHaveBeenCalled();
  expect(await users.findById(id)).not.toBeNull();
});

test('two servers with one store and one secret share the limit for test notifications', async () => {
  const shared = {
    ...accounts(), devices: new InMemoryDeviceRepository(), push: new FakePushAdapter(),
    signInAttempts: memorySignInAttempts(), signInAttemptSecret: randomUUID(),
  };
  const first = await serve(shared);
  const second = await serve(shared);
  expect((await first('POST', '/v1/me/devices/test')).status).toBe(200);
  const refused = await second('POST', '/v1/me/devices/test');
  expect(refused.status).toBe(429);
  expect(refused.headers.get('Retry-After')).toBe('60');
});

test('two servers with one store and one secret share the draft limit', async () => {
  const spy = vi.spyOn(JobService.prototype, 'draftNote');
  onTestFinished(() => spy.mockRestore());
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
