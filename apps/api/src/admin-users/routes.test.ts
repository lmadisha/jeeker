import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryAdminAuditRepository } from '../admin-audit/audit.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminUserRepository } from './user-admin.repository.fake';

const ids = {
  client: '10000000-0000-4000-8000-000000000001',
  worker: '10000000-0000-4000-8000-000000000002',
  moderator: '10000000-0000-4000-8000-000000000003',
  support: '10000000-0000-4000-8000-000000000004',
  finance: '10000000-0000-4000-8000-000000000005',
  super: '10000000-0000-4000-8000-000000000006',
  otherSuper: '10000000-0000-4000-8000-000000000007',
  suspended: '10000000-0000-4000-8000-000000000008',
  unknown: '10000000-0000-4000-8000-0000000000ff',
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (response: Response) => response.json() as Promise<any>;
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture() {
  const account = (id: string, firstName: string, over: Partial<UserAccount> = {}): UserAccount => ({
    id, types: [], adminLevel: null, idVerified: false, hasPayoutAccount: false, suspended: false,
    detailsComplete: true, firstName, ...over,
  });
  const accounts = [
    account(ids.client, 'Cleo', { types: ['client'] }),
    account(ids.worker, 'Wanda', { types: ['worker'], idVerified: true, hasPayoutAccount: true }),
    account(ids.moderator, 'Mo', { adminLevel: 'moderator' }),
    account(ids.support, 'Sam', { adminLevel: 'support' }),
    account(ids.finance, 'Fin', { adminLevel: 'finance' }),
    account(ids.super, 'Sue', { adminLevel: 'super_admin' }),
    account(ids.otherSuper, 'Sol', { adminLevel: 'super_admin' }),
    account(ids.suspended, 'Sid', { types: ['client'], suspended: true }),
  ];
  const users = new InMemoryUserRepository(accounts);
  const adminUsers = new InMemoryAdminUserRepository(users, {
    [ids.client]: { phone: '+27821234567', surname: 'Nkosi', history: { jobsPosted: 3 } },
    [ids.worker]: { phone: '+27829998888', surname: 'Dlamini', history: { bookingsAsWorker: 2, completedBookings: 1 } },
  });
  const adminAudit = new InMemoryAdminAuditRepository(users, { audit: () => adminUsers.audit });
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users,
    adminUsers,
    adminAudit,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (method: string, url: string, actor: string, body?: unknown, key: string | null = 'key') =>
    fetch(origin + url, {
      method,
      headers: {
        Authorization: `Bearer ${actor}`,
        'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = (url: string, actor = ids.support) => send('GET', url, actor);
  const suspend = (
    target: string, body: unknown, actor = ids.moderator, key: string | null = 'key',
  ) => send('POST', `/v1/admin/users/${target}/suspend`, actor, body, key);
  return { get, send, suspend, adminUsers, users };
}

test('every admin level searches by exact phone or name prefix and gets a masked, small summary', async () => {
  const { get } = await fixture();
  for (const actor of [ids.support, ids.moderator, ids.finance, ids.super]) {
    const response = await get(`/v1/admin/users?q=${encodeURIComponent('+27821234567')}`, actor);
    expect(response.status).toBe(200);
    const { users } = await json(response);
    expect(users).toEqual([
      {
        id: ids.client, firstName: 'Cleo', lastInitial: 'N', maskedPhone: '+27 ••• ••• 4567',
        roles: ['client'], adminLevel: null, suspended: false,
      },
    ]);
  }
  const byName = await json(await get('/v1/admin/users?q=wa'));
  expect(byName.users.map((user: { id: string }) => user.id)).toEqual([ids.worker]);
  expect(JSON.stringify(byName)).not.toContain('9998888');
  expect((await json(await get('/v1/admin/users?q=dl'))).users).toHaveLength(1);
  expect((await json(await get('/v1/admin/users?q=%2B27820000000'))).users).toEqual([]);
});

test('a search needs a phone or at least two characters', async () => {
  const { get } = await fixture();
  for (const url of ['/v1/admin/users', '/v1/admin/users?q=', '/v1/admin/users?q=w', '/v1/admin/users?q=%20a%20']) {
    const response = await get(url);
    expect(response.status, url).toBe(422);
    expect((await json(response)).error.details).toEqual({ field: 'q' });
  }
});

test('the detail has account, level and history counts, and nothing private', async () => {
  const { get } = await fixture();
  const response = await get(`/v1/admin/users/${ids.worker}`);
  expect(response.status).toBe(200);
  const { user } = await json(response);
  expect(user).toMatchObject({
    id: ids.worker, firstName: 'Wanda', lastInitial: 'D', maskedPhone: '+27 ••• ••• 8888', roles: ['worker'],
    userLevel: 3, adminLevel: null, idVerified: true, suspended: false, suspendedAt: null,
    history: { jobsPosted: 0, bookingsAsClient: 0, bookingsAsWorker: 2, completedBookings: 1, openDisputes: 0, reportsAgainst: 0 },
  });
  expect(Object.keys(user).sort()).toEqual([
    'adminLevel', 'createdAt', 'firstName', 'history', 'id', 'idVerified', 'lastInitial', 'maskedPhone',
    'roles', 'suspended', 'suspendedAt', 'userLevel',
  ]);
  expect((await get(`/v1/admin/users/${ids.unknown}`)).status).toBe(404);
  expect((await get('/v1/admin/users/not-a-uuid')).status).toBe(404);
});

test('only staff may read users, and only a moderator or super admin may suspend', async () => {
  const { get, suspend } = await fixture();
  for (const actor of [ids.client, ids.worker]) {
    expect((await get('/v1/admin/users?q=Cleo', actor)).status).toBe(403);
    expect((await get(`/v1/admin/users/${ids.client}`, actor)).status).toBe(403);
    expect((await suspend(ids.worker, { suspend: true }, actor)).status).toBe(403);
  }
  for (const actor of [ids.support, ids.finance]) {
    const response = await suspend(ids.client, { suspend: true }, actor);
    expect(response.status).toBe(403);
    expect((await json(response)).error.code).toBe('forbidden');
  }
  expect((await get('/v1/admin/users?q=Cleo', 'nobody')).status).toBe(401);
});

test('suspend and restore flip the account, audit once each, and a suspended user is refused until restored', async () => {
  const { get, send, suspend, adminUsers, users } = await fixture();
  const earnings = () => send('GET', '/v1/me/earnings', ids.client, undefined, null);
  const code = async () => (await json(await earnings())).error?.code;

  expect(await code()).not.toBe('account_suspended');
  const on = await suspend(ids.client, { suspend: true, reason: 'Harassing workers' });
  expect(on.status).toBe(200);
  expect(await json(on)).toEqual({ user: { id: ids.client, suspended: true } });
  expect((await users.findById(ids.client))?.suspended).toBe(true);
  expect((await json(await get(`/v1/admin/users/${ids.client}`))).user.suspended).toBe(true);

  const refused = await earnings();
  expect(refused.status).toBe(403);
  expect((await json(refused)).error.code).toBe('account_suspended');
  const me = await send('GET', '/v1/me', ids.client, undefined, null);
  expect(me.status).toBe(200);
  expect((await json(me)).suspended).toBe(true);

  expect((await suspend(ids.client, { suspend: true }, ids.super, 'again')).status).toBe(200);
  expect(adminUsers.audit).toHaveLength(1);
  expect(adminUsers.audit[0]).toMatchObject({
    actorId: ids.moderator, action: 'user.suspend', targetType: 'user', targetId: ids.client,
    details: { reason: 'Harassing workers' },
  });

  expect((await suspend(ids.client, { suspend: false }, ids.moderator, 'restore')).status).toBe(200);
  expect(await code()).not.toBe('account_suspended');
  expect(adminUsers.audit.map((row) => row.action)).toEqual(['user.suspend', 'user.restore']);
  expect((await suspend(ids.client, { suspend: false }, ids.super, 'restore-2')).status).toBe(200);
  expect(adminUsers.audit).toHaveLength(2);
});

test('retrying a suspension with the same key replays it and writes one audit row', async () => {
  const { suspend, adminUsers } = await fixture();
  const results = await Promise.all([
    suspend(ids.worker, { suspend: true, reason: 'Spam' }),
    suspend(ids.worker, { suspend: true, reason: 'Spam' }),
  ]);
  expect(results.map((response) => response.status)).toEqual([200, 200]);
  expect(adminUsers.audit).toHaveLength(1);
  const conflict = await suspend(ids.worker, { suspend: true, reason: 'Other' });
  expect(conflict.status).toBe(409);
  expect((await json(conflict)).error.code).toBe('idempotency_conflict');
});

test('refuses your own row, staff targets for a moderator, unknown ids and bad bodies', async () => {
  const { suspend, send, adminUsers } = await fixture();
  expect((await suspend(ids.moderator, { suspend: true })).status).toBe(403);
  expect((await suspend(ids.super, { suspend: true }, ids.super)).status).toBe(403);
  expect((await suspend(ids.support, { suspend: true })).status).toBe(403);
  expect((await suspend(ids.super, { suspend: true })).status).toBe(403);
  expect((await suspend(ids.unknown, { suspend: true })).status).toBe(404);
  expect((await suspend('not-a-uuid', { suspend: true })).status).toBe(404);
  for (const body of [{}, { suspend: 'yes' }, { suspend: true, extra: 1 }, { suspend: true, reason: '' }, { suspend: true, reason: 'x'.repeat(501) }, []]) {
    expect((await suspend(ids.client, body)).status).toBe(422);
  }
  expect((await suspend(ids.client, { suspend: true }, ids.moderator, null)).status).toBe(422);
  expect((await send('GET', `/v1/admin/users/${ids.client}/suspend`, ids.moderator)).status).toBe(405);
  expect(adminUsers.audit).toEqual([]);
  expect((await suspend(ids.support, { suspend: true }, ids.super, 'staff')).status).toBe(200);
  expect(adminUsers.audit).toHaveLength(1);
});

test('a suspended admin is refused everywhere but GET /v1/me', async () => {
  const { send, suspend } = await fixture();
  expect((await suspend(ids.moderator, { suspend: true }, ids.super)).status).toBe(200);
  const response = await send('GET', '/v1/admin/users?q=Cleo', ids.moderator);
  expect(response.status).toBe(403);
  expect((await json(response)).error.code).toBe('account_suspended');
  expect((await send('GET', '/v1/me', ids.moderator)).status).toBe(200);
});
