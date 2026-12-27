import { once } from 'node:events';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { NOTIFICATION_KINDS, PROFILE_PHOTO_MAX_BYTES } from '@jeeker/shared';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryUserRepository } from './user.repository.fake';
import type { UserAccount } from './user.repository';
import { createApiServer, type ApiServerOptions } from '../server';

const verifiedBoth: UserAccount = {
  id: 'u1',
  types: ['client', 'worker'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
};
const suspended: UserAccount = { ...verifiedBoth, id: 'u2', suspended: true };
const adminOnly: UserAccount = { ...verifiedBoth, id: 'u3', types: [], adminLevel: 'moderator' };

const suspendedAdmin: UserAccount = { ...adminOnly, id: 'u4', suspended: true };
const typeless: UserAccount = { ...verifiedBoth, id: 'u5', types: [], detailsComplete: false };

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
  vi.unstubAllEnvs();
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
  expect(body).toHaveProperty('surname', null);
  expect(Object.keys(body).sort()).toEqual(['admin_level', 'details_complete', 'email', 'email_verified', 'first_name', 'id', 'level', 'pendingEmail', 'permissions', 'phone', 'photo_url', 'settings', 'surname', 'suspended', 'types']);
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

test('admin-only account can read its own account and link a phone', async () => {
  const { status, body } = await get(full, 't3');
  expect(status).toBe(200);
  expect(body).toMatchObject({ id: 'u3', types: [], admin_level: 'moderator' });
  expect(body.permissions['admin.users.suspend']).toBe('yes');
  expect(body.permissions['admin.ledger.view']).toBe('no');
  expect(body.permissions['jobs.post']).toBe('no');
  expect(body.permissions['account.manage']).toBe('no');
  expect(body.permissions['account.phone']).toBe('own');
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
    auth: new FakeAuthAdapter({ t1: 'u1', t2: 'u2', t3: 'u3', t5: 'u5' }),
    users: new InMemoryUserRepository([
      { ...verifiedBoth },
      { ...suspended },
      { ...adminOnly },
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
  ])('422 validation_failed: %s', async (_label, payload) => {
    const { status, body } = await post(fresh(), 't1', payload);
    expect(status).toBe(422);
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
    expect(body.error).toMatchObject({ code: 'account_suspended' });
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

describe('PATCH /v1/me', () => {
  const today = Date.parse('2026-12-08T10:00:00Z');
  const valid = { first_name: 'Thandi', surname: 'Nkosi', date_of_birth: '2000-05-17' };
  const withClock = () => ({ ...fresh(), now: () => today });

  async function patch(options: ApiServerOptions, token: string | undefined, body: unknown, key?: string) {
    const port = await portFor(options);
    const response = await fetch(`http://127.0.0.1:${port}/v1/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key && { 'Idempotency-Key': key }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, text: await response.clone().text(), body: (await response.json()) as Body };
  }

  test('200 saves the details and makes the names available only on GET /v1/me', async () => {
    const options = withClock();
    const { status, body } = await patch(options, 't5', { ...valid, first_name: '  Thandi ' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: 'u5', details_complete: true });
    expect(options.users.details.get('u5')).toEqual({ firstName: 'Thandi', surname: 'Nkosi', dateOfBirth: '2000-05-17' });
    expect((await get(options, 't5')).body).toMatchObject({ details_complete: true, first_name: 'Thandi', surname: 'Nkosi' });
    expect(body).not.toHaveProperty('surname');
    expect(JSON.stringify(body)).not.toMatch(/Thandi|Nkosi|2000-05-17/);
    const roles = await post(options, 't5', { types: ['client'] });
    expect(roles.status).toBe(200);
    expect(roles.body).not.toHaveProperty('surname');
  });

  test('a complete account can change names without resending its date of birth', async () => {
    const options = withClock();
    await patch(options, 't5', valid);
    const names = { first_name: 'Thandiwe', surname: 'Nkosi' };
    const first = await patch(options, 't5', names, 'names');
    expect(first.status).toBe(200);
    expect(first.body).not.toHaveProperty('surname');
    expect((await get(options, 't5')).body).toMatchObject(names);
    expect(options.users.details.get('u5')?.dateOfBirth).toBe(valid.date_of_birth);

    expect((await patch(options, 't5', { ...names, first_name: 'Thandi' }, 'other-names')).status).toBe(200);
    expect(await patch(options, 't5', names, 'names')).toEqual(first);
    expect((await get(options, 't5')).body).toMatchObject({ first_name: 'Thandi' });
  });

  test('the date of birth is set once: another date is 422 locked, the same date only updates names', async () => {
    const options = withClock();
    await patch(options, 't5', valid);
    const locked = await patch(options, 't5', { ...valid, date_of_birth: '1999-01-01' });
    expect(locked.status).toBe(422);
    expect(locked.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'date_of_birth', reason: 'locked' } });
    expect(locked.text).not.toMatch(/1999|2000-05-17/);
    expect((await patch(options, 't5', { ...valid, first_name: 'Thandiwe' })).status).toBe(200);
    expect(options.users.details.get('u5')).toMatchObject({ firstName: 'Thandiwe', dateOfBirth: '2000-05-17' });
  });

  test('exactly 18 today is allowed, 17 years and 364 days is not', async () => {
    const options = withClock();
    expect((await patch(options, 't5', { ...valid, date_of_birth: '2008-12-08' })).status).toBe(200);
    const { status, body } = await patch(options, 't1', { ...valid, date_of_birth: '2008-12-09' });
    expect(status).toBe(422);
    expect(body.error).toMatchObject({
      code: 'validation_failed',
      details: { field: 'date_of_birth', reason: 'under_minimum_age' },
    });
    expect(options.users.details.has('u1')).toBe(false);
  });

  test.each([
    ['future date', { date_of_birth: '2027-01-01' }, 'date_of_birth'],
    ['not a real date', { date_of_birth: '2001-02-30' }, 'date_of_birth'],
    ['wrong format', { date_of_birth: '17/05/2000' }, 'date_of_birth'],
    ['missing date', { date_of_birth: undefined }, 'date_of_birth'],
    ['empty first name', { first_name: '' }, 'first_name'],
    ['blank surname', { surname: '   ' }, 'surname'],
    ['name too long', { first_name: 'a'.repeat(61) }, 'first_name'],
    ['name not a string', { surname: 7 }, 'surname'],
  ])('422 validation_failed: %s', async (_label, change, field) => {
    const { status, body, text } = await patch(withClock(), 't5', { ...valid, ...change });
    expect(status).toBe(422);
    expect(body.error).toMatchObject({ code: 'validation_failed', details: { field } });
    expect(body.error.details).not.toHaveProperty('reason');
    expect(text).not.toMatch(/Thandi|Nkosi|2000-05-17/);
  });

  test('422 for a body that is not JSON', async () => {
    expect((await patch(withClock(), 't5', 'nope')).status).toBe(422);
  });

  test('401 without a valid token', async () => {
    expect((await patch(withClock(), undefined, valid)).status).toBe(401);
    expect((await patch(withClock(), 'nope', valid)).status).toBe(401);
  });

  test('a suspended user gets 403 and nothing is saved', async () => {
    const options = withClock();
    const { status, body } = await patch(options, 't2', valid);
    expect(status).toBe(403);
    expect(body.error).toMatchObject({ code: 'account_suspended' });
    expect(options.users.details.size).toBe(0);
  });

  test('same key and body replays the first response, same key and other body is 409', async () => {
    const options = withClock();
    const first = await patch(options, 't5', valid, 'k1');
    const replay = await patch(options, 't5', valid, 'k1');
    expect(replay).toEqual(first);
    const other = await patch(options, 't5', { ...valid, surname: 'Dlamini' }, 'k1');
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('idempotency_conflict');
    expect(options.users.details.get('u5')?.surname).toBe('Nkosi');
  });

  test('a key used for roles does not collide with the same key for details', async () => {
    const options = withClock();
    expect((await post(options, 't5', { types: ['client'] }, 'k1')).status).toBe(200);
    expect((await patch(options, 't5', valid, 'k1')).status).toBe(200);
  });

  describe('settings', () => {
    const defaults = Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, true]));
    const disableMessages = { settings: { notifications: { message: false } } };

    test('includes configured web policy URLs and omits an unsupported scheme', async () => {
      vi.stubEnv('TERMS_URL', 'https://policies.example.test/terms');
      vi.stubEnv('PRIVACY_URL', 'mailto:privacy@example.test');
      vi.stubEnv('CANCELLATION_POLICY_URL', 'https://policies.example.test/cancellations');

      const { status, body } = await get(withClock(), 't1');
      expect(status).toBe(200);
      expect(body).toHaveProperty('policy_urls', {
        terms: 'https://policies.example.test/terms',
        cancellation: 'https://policies.example.test/cancellations',
      });
    });

    test('defaults include all existing kinds, and updates only the caller and supplied kinds', async () => {
      const options = withClock();
      expect((await get(options, 't1')).body).toHaveProperty('settings', {
        language: 'en', notifications: defaults,
      });
      const saved = await patch(options, 't1', disableMessages, 'disable-messages');
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({
        settings: { language: 'en', notifications: { ...defaults, message: false } },
      });
      expect((await patch(options, 't1', {
        settings: { language: 'en', notifications: { hire: false } },
      }, 'disable-hire')).status).toBe(200);
      expect((await get(options, 't1')).body).toMatchObject({
        settings: { language: 'en', notifications: { ...defaults, message: false, hire: false } },
      });
      expect((await get(options, 't5')).body).toMatchObject({
        settings: { language: 'en', notifications: defaults },
      });
      expect(options.users.details.size).toBe(0);
    });

    test.each([
      ['unsupported language', { language: 'fr' }],
      ['null settings', null],
      ['list of preferences', { notifications: ['message'] }],
      ['unknown kind', { notifications: { unknown: false } }],
      ['non-boolean choice', { notifications: { message: 'false' } }],
    ])('rejects %s without changing preferences', async (_label, settings) => {
      const options = withClock();
      const rejected = await patch(options, 't1', { settings }, 'invalid-settings');
      expect(rejected.status).toBe(422);
      expect(rejected.body.error.code).toBe('validation_failed');
      expect((await get(options, 't1')).body).toMatchObject({ settings: { notifications: defaults } });
    });

    test.each(['payment', 'cancellation'] as const)('rejects turning off %s without saving other changes', async (kind) => {
      const options = withClock();
      const rejected = await patch(options, 't1', {
        settings: { notifications: { [kind]: false, message: false } },
      }, 'locked-notice');
      expect(rejected.status).toBe(422);
      expect(rejected.body.error).toMatchObject({
        code: 'validation_failed', details: { field: 'settings.notifications' },
      });
      expect((await get(options, 't1')).body).toMatchObject({ settings: { notifications: defaults } });
    });

    test('reports required notices as enabled even when stored choices are false', async () => {
      const options = withClock();
      await options.users.updateSettings(verifiedBoth.id, {
        notifications: { payment: false, cancellation: false, message: false },
      });
      expect((await get(options, 't1')).body).toMatchObject({
        settings: { notifications: { ...defaults, message: false } },
      });
    });

    test('requires an idempotency key for settings writes', async () => {
      const options = withClock();
      const rejected = await patch(options, 't1', disableMessages);
      expect(rejected.status).toBe(422);
      expect(rejected.body.error.code).toBe('validation_failed');
      expect((await get(options, 't1')).body).toMatchObject({ settings: { notifications: defaults } });
    });

    test('replays the original response without reapplying settings and scopes keys to the caller', async () => {
      const options = withClock();
      const enableMessages = { settings: { notifications: { message: true } } };
      const first = await patch(options, 't1', disableMessages, 'first');
      expect(first.status).toBe(200);
      expect((await patch(options, 't1', enableMessages, 'second')).status).toBe(200);
      expect(await patch(options, 't1', disableMessages, 'first')).toEqual(first);
      expect((await get(options, 't1')).body).toMatchObject({ settings: { notifications: defaults } });
      const conflict = await patch(options, 't1', enableMessages, 'first');
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe('idempotency_conflict');
      expect((await patch(options, 't5', enableMessages, 'first')).status).toBe(200);
    });

    test('saves details and settings together and leaves both unchanged if the birth date is locked', async () => {
      const options = withClock();
      const first = await patch(options, 't5', { ...valid, ...disableMessages }, 'first');
      expect(first.status).toBe(200);
      const locked = await patch(options, 't5', {
        ...valid,
        first_name: 'Thandiwe',
        date_of_birth: '1999-01-01',
        settings: { notifications: { message: true } },
      }, 'locked');
      expect(locked.status).toBe(422);
      expect(locked.body.error).toMatchObject({ details: { field: 'date_of_birth', reason: 'locked' } });
      expect((await get(options, 't5')).body).toMatchObject({
        first_name: valid.first_name,
        settings: { notifications: { ...defaults, message: false } },
      });
    });
  });

  test('nothing is logged', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
    await patch(withClock(), 't5', valid);
    await patch(withClock(), 't5', { ...valid, date_of_birth: '2015-01-01' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('PUT /v1/me/photo', () => {
  // One-pixel images in each supported format.
  const images = [
    ['image/jpeg', 'jpg', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAHCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ADoDFU3/2Q=='],
    ['image/png', 'png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEX/AAAZ4gk3AAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg=='],
    ['image/webp', 'webp', 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoBAAEAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA='],
  ] as const;
  const jpeg = Buffer.from(images[0][2], 'base64');

  function setup() {
    const storage = new FakeStorageAdapter();
    return { ...fresh(), storage, put: vi.spyOn(storage, 'put') };
  }

  async function upload(options: ApiServerOptions, token: string | undefined, bytes = jpeg, contentType = 'image/jpeg', key: string | null = 'photo-1') {
    const port = await portFor(options);
    const response = await fetch(`http://127.0.0.1:${port}/v1/me/photo`, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key && { 'Idempotency-Key': key }),
      },
      body: bytes,
    });
    return { status: response.status, cacheControl: response.headers.get('cache-control'), body: (await response.json()) as Body };
  }

  test('401 when signed out, before checking the key or image', async () => {
    const options = setup();
    const { status, body } = await upload(options, undefined, Buffer.from('text'), 'image/jpeg', null);
    expect(status).toBe(401);
    expect(body.error.code).toBe('unauthenticated');
    expect(options.put).not.toHaveBeenCalled();
  });

  test('403 when suspended, before checking the key or image', async () => {
    const options = setup();
    const { status, body } = await upload(options, 't2', Buffer.from('text'), 'image/jpeg', null);
    expect(status).toBe(403);
    expect(body.error).toMatchObject({ code: 'account_suspended' });
    expect(options.put).not.toHaveBeenCalled();
  });

  test('403 when an admin-only account tries to write a photo', async () => {
    const options = setup();
    const { status, body } = await upload(options, 't3');
    expect(status).toBe(403);
    expect(body.error.code).toBe('permission_denied');
    expect(options.put).not.toHaveBeenCalled();
  });

  test('422 when missing Idempotency-Key', async () => {
    const options = setup();
    const { status, body } = await upload(options, 't1', jpeg, 'image/jpeg', null);
    expect(status).toBe(422);
    expect(body.error).toMatchObject({ code: 'validation_failed', details: { field: 'idempotency_key' } });
    expect(options.put).not.toHaveBeenCalled();
  });

  test('413 when the body exceeds 4 MiB, with no upload or account update', async () => {
    const options = setup();
    const oversized = Buffer.alloc(PROFILE_PHOTO_MAX_BYTES + 1);
    jpeg.copy(oversized);
    const { status, body } = await upload(options, 't1', oversized);
    expect(status).toBe(413);
    expect(body.error.code).toBe('payload_too_large');
    expect(options.put).not.toHaveBeenCalled();
    expect((await get(options, 't1')).body).toMatchObject({ photo_url: null });
  });

  test('413 for a chunked upload even if the sender has not ended the body', async () => {
    const options = setup();
    const port = await portFor(options);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port,
        path: '/v1/me/photo',
        method: 'PUT',
        headers: {
          Authorization: 'Bearer t1',
          'Idempotency-Key': 'chunked',
          'Content-Type': 'image/jpeg',
        },
      });
      req.on('error', reject);
      req.on('response', (res) => {
        res.resume();
        res.on('end', () => {
          resolve(res.statusCode);
          req.destroy();
        });
      });
      req.setTimeout(2000, () => req.destroy(new Error('Timed out waiting for 413.')));
      req.write(Buffer.alloc(PROFILE_PHOTO_MAX_BYTES + 1));
    });
    expect(status).toBe(413);
    expect(options.put).not.toHaveBeenCalled();
  });

  test.each([
    ['text with an image header', Buffer.from('This is not a photo.'), 'image/jpeg'],
    ['image with a mismatched image header', jpeg, 'image/png'],
  ])('415 for %s', async (_label, bytes, contentType) => {
    const options = setup();
    const { status, body } = await upload(options, 't1', bytes, contentType);
    expect(status).toBe(415);
    expect(body.error.code).toBe('unsupported_media_type');
    expect(options.put).not.toHaveBeenCalled();
  });

  test.each(images)('200 uploads %s and saves the private path under the caller id', async (contentType, ext, encoded) => {
    const options = setup();
    const bytes = Buffer.from(encoded, 'base64');
    // Basic details can be completed before the user has chosen a role.
    const { status, body, cacheControl } = await upload(options, 't5', bytes, contentType);
    expect(status).toBe(200);
    expect(cacheControl).toBe('no-store');
    expect(body).toEqual({ photo_url: expect.stringMatching(/^https:\/\/fake-storage\.invalid\//) });
    expect(options.put).toHaveBeenCalledTimes(1);
    const [path, storedBytes, storedType] = options.put.mock.calls[0]!;
    expect(path).toMatch(new RegExp(`^profile-photos/u5/[0-9a-f-]{36}\\.${ext}$`));
    expect(storedBytes).toEqual(bytes);
    expect(storedType).toBe(contentType);
    expect((await options.users.findById('u5'))?.photoPath).toBe(path);
    expect(JSON.stringify(body)).not.toContain(path);
  });

  test('was null, then GET returns the current signed URL after each upload', async () => {
    const options = setup();
    expect((await get(options, 't1')).body).toMatchObject({ photo_url: null });
    const first = await upload(options, 't1');
    expect((await get(options, 't1')).body).toMatchObject(first.body);
    const second = await upload(options, 't1', jpeg, 'image/jpeg', 'photo-2');
    const latest = (await get(options, 't1')).body;
    expect(latest).toMatchObject(second.body);
    expect(latest).not.toHaveProperty('photo_path');
    expect(options.put.mock.calls[1]?.[0]).not.toBe(options.put.mock.calls[0]?.[0]);
    expect(second.body).not.toEqual(first.body);
  });

  test('concurrent identical requests reuse the upload and a different image with the same key returns 409', async () => {
    const options = setup();
    const [first, replay] = await Promise.all([upload(options, 't1'), upload(options, 't1')]);
    expect(first.status).toBe(200);
    expect(replay).toEqual(first);
    const conflict = await upload(options, 't1', Buffer.from(images[1][2], 'base64'), 'image/png');
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('idempotency_conflict');
    expect(options.put).toHaveBeenCalledTimes(1);
  });

  test('returns an error when saving the path fails after upload', async () => {
    const options = setup();
    const cleanup = vi.spyOn(options.storage, 'delete');
    vi.spyOn(options.users, 'updatePhotoPath').mockImplementationOnce(async (_id, _path, store) => {
      await store?.();
      throw new Error('database failure');
    });
    const { status, body } = await upload(options, 't1');
    expect(status).toBe(500);
    expect(body.error.code).toBe('internal_error');
    expect(body).not.toHaveProperty('photo_url');
    expect(options.put).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(options.put.mock.calls[0]![0]);
    expect((await get(options, 't1')).body).toMatchObject({ photo_url: null });
  });

  test('GET /v1/me still answers with a null photo when the link cannot be signed', async () => {
    const options = setup();
    expect((await upload(options, 't1')).status).toBe(200);
    vi.spyOn(options.storage, 'signedReadUrl').mockRejectedValueOnce(new Error('signing failure'));
    const { status, body } = await get(options, 't1');
    expect(status).toBe(200);
    expect(body).toMatchObject({ photo_url: null });
  });

  test('rejects an Idempotency-Key longer than 255 characters before storing anything', async () => {
    const options = setup();
    const { status } = await upload(options, 't1', undefined, undefined, 'k'.repeat(256));
    expect(status).toBe(422);
    expect(options.put).not.toHaveBeenCalled();
  });

  test('405 for another method', async () => {
    const { status, body } = await get(setup(), 't1', 'GET', '/v1/me/photo');
    expect(status).toBe(405);
    expect(body.error.code).toBe('method_not_allowed');
  });
});
