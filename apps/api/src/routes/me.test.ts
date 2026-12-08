import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, test } from 'vitest';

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
  types?: string[];
  error: { code: string; details?: Record<string, unknown> };
}

const servers: ReturnType<typeof createApiServer>[] = [];
// One server per options object, so Idempotency-Key state survives between calls.
const ports = new Map<ApiServerOptions, Promise<number>>();
function portFor(options: ApiServerOptions) {
  let port = ports.get(options);
  if (!port) {
    const server = createApiServer(options).listen(0, '127.0.0.1');
    servers.push(server);
    port = once(server, 'listening').then(() => (server.address() as AddressInfo).port);
    ports.set(options, port);
  }
  return port;
}

afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  ports.clear();
});

async function get(options: ApiServerOptions, token?: string, method = 'GET', path = '/v1/me') {
  const port = await portFor(options);
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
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

test('a user with no type gets 200 and types: [] so the app shows S-04', async () => {
  const { status, body } = await get(full, 't5');
  expect(status).toBe(200);
  expect(body).toMatchObject({ id: 'u5', types: [] });
});

test('503 when accounts are not wired and 405 for other methods', async () => {
  expect((await get({ auth: full.auth }, 't1')).status).toBe(503);
  expect((await get(full, 't1', 'POST')).status).toBe(405);
});

async function post(options: ApiServerOptions, token: string | undefined, body: unknown, key?: string) {
  const port = await portFor(options);
  const response = await fetch(`http://127.0.0.1:${port}/v1/me/roles`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(key && { 'Idempotency-Key': key }),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Body };
}

function fresh() {
  return {
    auth: new FakeAuthAdapter({ t1: 'u1', t2: 'u2', t5: 'u5' }),
    users: new InMemoryUserRepository([
      { ...verifiedBoth },
      { ...suspended },
      { ...typeless },
    ]),
  };
}

describe('POST /v1/me/roles', () => {
  test('first pick, then GET /v1/me returns the chosen types', async () => {
    const options = fresh();
    const picked = await post(options, 't5', { types: ['worker'] });
    expect(picked.status).toBe(200);
    expect(picked.body.types).toEqual(['worker']);
    expect((await get(options, 't5')).body.types).toEqual(['worker']);
  });

  test('a user with types can switch to both and drop one', async () => {
    const options = fresh();
    expect((await post(options, 't1', { types: ['client'] })).body.types).toEqual(['client']);
    expect((await post(options, 't1', { types: ['worker', 'client'] })).body.types).toEqual(['client', 'worker']);
  });

  test.each([
    ['empty list', { types: [] }],
    ['missing types', {}],
    ['unknown type', { types: ['admin'] }],
    ['not an array', { types: 'client' }],
    ['not JSON', 'nope'],
  ])('400 validation_failed: %s', async (_label, payload) => {
    const { status, body } = await post(fresh(), 't1', payload);
    expect(status).toBe(400);
    expect(body.error.code).toBe('validation_failed');
  });

  test('401 without a valid token', async () => {
    expect((await post(fresh(), undefined, { types: ['client'] })).status).toBe(401);
    expect((await post(fresh(), 'nope', { types: ['client'] })).status).toBe(401);
  });

  test('a suspended user cannot change types', async () => {
    const options = fresh();
    const { status, body } = await post(options, 't2', { types: ['client'] });
    expect(status).toBe(403);
    expect(body.error).toMatchObject({ code: 'permission_denied', details: { permission: 'roles.switch' } });
    expect((await get(options, 't2')).body.types).toEqual(['client', 'worker']);
  });

  test('same key and body replays the first response, same key and other body is 409', async () => {
    const options = fresh();
    const first = await post(options, 't5', { types: ['client'] }, 'k1');
    // The account changes in between; a replay must still return the first response.
    await post(options, 't5', { types: ['worker'] });
    const replay = await post(options, 't5', { types: ['client'] }, 'k1');
    expect(replay).toEqual(first);
    expect((await get(options, 't5')).body.types).toEqual(['worker']);
    const other = await post(options, 't5', { types: ['worker'] }, 'k1');
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('idempotency_conflict');
  });

  test('405 for other methods', async () => {
    expect((await get(full, 't1', 'GET', '/v1/me/roles')).status).toBe(405);
  });
});
