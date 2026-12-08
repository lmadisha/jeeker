import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryUserRepository } from '../repositories/users.fake';
import type { UserAccount } from '../repositories/users';
import { createApiServer, type ApiServerOptions } from '../server';

const verifiedBoth: UserAccount = {
  id: 'u1',
  types: ['client', 'worker'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
};
const suspended: UserAccount = { ...verifiedBoth, id: 'u2', suspended: true };
const adminOnly: UserAccount = { ...verifiedBoth, id: 'u3', types: [], adminLevel: 'moderator' };

const suspendedAdmin: UserAccount = { ...adminOnly, id: 'u4', suspended: true };
const typeless: UserAccount = { ...verifiedBoth, id: 'u5', types: [] };

const full: ApiServerOptions = {
  auth: new FakeAuthAdapter({ t1: 'u1', t2: 'u2', t3: 'u3', t4: 'u4', t5: 'u5', ghost: 'nobody' }),
  users: new InMemoryUserRepository([verifiedBoth, suspended, adminOnly, suspendedAdmin, typeless]),
};

interface Body {
  id?: string;
  permissions: Record<string, string>;
  suspended?: boolean;
  error: { code: string; details?: Record<string, unknown> };
}

const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function get(options: ApiServerOptions, token?: string, method = 'GET') {
  const server = createApiServer(options).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}/v1/me`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, body: (await response.json()) as Body };
}

test('returns types, level, admin level and permissions', async () => {
  const { status, body } = await get(full, 't1');
  expect(status).toBe(200);
  expect(body).toMatchObject({ id: 'u1', types: ['client', 'worker'], level: 2, admin_level: null, suspended: false });
  expect(body.permissions['jobs.post']).toBe('own');
  expect(body.permissions['applications.create']).toBe('yes');
  expect(body.permissions['payouts.receive']).toBe('no');
});

test('never returns payout or date of birth fields', async () => {
  const { body } = await get(full, 't1');
  expect(Object.keys(body).sort()).toEqual(['admin_level', 'id', 'level', 'permissions', 'suspended', 'types']);
});

test.each([
  ['no token', undefined],
  ['unknown token', 'nope'],
  ['token for a user that does not exist', 'ghost'],
])('401 unauthenticated: %s', async (_label, token) => {
  const { status, body } = await get(full, token);
  expect(status).toBe(401);
  expect(body.error.code).toBe('unauthenticated');
});

test('401 when no auth adapter is configured', async () => {
  const { status, body } = await get({ users: full.users }, 't1');
  expect(status).toBe(401);
  expect(body.error.code).toBe('unauthenticated');
});

test('a suspended user can still read their account', async () => {
  const { status, body } = await get(full, 't2');
  expect(status).toBe(200);
  expect(body.suspended).toBe(true);
  expect(body.permissions['jobs.post']).toBe('no');
});

test('admin-only account gets 200 with admin permissions only', async () => {
  const { status, body } = await get(full, 't3');
  expect(status).toBe(200);
  expect(body).toMatchObject({ id: 'u3', types: [], admin_level: 'moderator' });
  expect(body.permissions['admin.users.suspend']).toBe('yes');
  expect(body.permissions['admin.ledger.view']).toBe('no');
  expect(body.permissions['jobs.post']).toBe('no');
  expect(body.permissions['account.manage']).toBe('no');
});

test('suspended admin can read /v1/me and holds only own reads', async () => {
  const { status, body } = await get(full, 't4');
  expect(status).toBe(200);
  expect(body.suspended).toBe(true);
  expect(body.permissions['admin.users.suspend']).toBe('no');
  expect(body.permissions['admin.users.view']).toBe('own');
});

test('403 permission_denied for a non-admin with no type', async () => {
  const { status, body } = await get(full, 't5');
  expect(status).toBe(403);
  expect(body.error).toMatchObject({ code: 'permission_denied', details: { permission: 'account.manage' } });
});

test('503 when accounts are not wired and 405 for other methods', async () => {
  expect((await get({ auth: full.auth }, 't1')).status).toBe(503);
  expect((await get(full, 't1', 'POST')).status).toBe(405);
});
