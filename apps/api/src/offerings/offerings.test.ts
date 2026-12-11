import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemoryOfferingRepository } from './offering.repository.fake';

const MOWING = '11111111-1111-4111-8111-111111111111';
const PAINT = '22222222-2222-4222-8222-222222222222';
const RETIRED = '33333333-3333-4333-8333-333333333333';

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['worker'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

function setup() {
  const users = new InMemoryUserRepository([
    user('w1'),
    user('w2'),
    user('c1', { types: ['client'] }),
  ]);
  const offerings = new InMemoryOfferingRepository([
    { id: MOWING, name: 'Mowing', needs_review: false },
    { id: PAINT, name: 'Painting', needs_review: false },
    { id: RETIRED, name: 'Retired', needs_review: false, is_active: false },
  ]);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ worker: 'w1', other: 'w2', client: 'c1' }),
    users,
    offerings,
  }).listen(0, '127.0.0.1');
  return {
    offerings,
    server,
    port: once(server, 'listening').then(() => (server.address() as AddressInfo).port),
  };
}

const open: ReturnType<typeof setup>[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.server.close();
});

interface Body {
  offering?: Record<string, unknown>;
  offerings?: Record<string, unknown>[];
  error: { code: string; details: { field?: string } };
}

async function call(
  env: ReturnType<typeof setup>,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; key?: string } = {},
) {
  if (!open.includes(env)) open.push(env);
  const response = await fetch(`http://127.0.0.1:${await env.port}${path}`, {
    method,
    headers: {
      ...(opts.token && { Authorization: `Bearer ${opts.token}` }),
      ...(opts.key && { 'Idempotency-Key': opts.key }),
      ...(opts.body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json().catch(() => null)) as Body,
  };
}

const valid = {
  rate_cents: 15000,
  currency: 'ZAR',
  base_location: { lat: -33.92, lng: 18.42 },
  max_distance_km: 25,
  availability: { days: ['wed', 'mon'] },
};
const put = (
  env: ReturnType<typeof setup>,
  category: string,
  body: unknown,
  key: string | null = `k-${Math.random()}`,
  token = 'worker',
) => call(env, 'PUT', `/v1/me/offerings/${category}`, { token, body, key: key ?? undefined });

test('401 without a session', async () => {
  const env = setup();
  expect((await call(env, 'GET', '/v1/me/offerings')).status).toBe(401);
  expect(
    (await call(env, 'PUT', `/v1/me/offerings/${MOWING}`, { body: valid, key: 'k' })).status,
  ).toBe(401);
});

test('403 for a user who is not a worker', async () => {
  const env = setup();
  const list = await call(env, 'GET', '/v1/me/offerings', { token: 'client' });
  expect(list.status).toBe(403);
  expect(list.body.error.code).toBe('permission_denied');
  expect((await put(env, MOWING, valid, 'k', 'client')).status).toBe(403);
  expect(env.offerings.offerings).toHaveLength(0);
});

test('201 on create then 200 on update, week order, stats untouched', async () => {
  const env = setup();
  const created = await put(env, MOWING, valid);
  expect(created.status).toBe(201);
  expect(created.body.offering).toMatchObject({
    category_id: MOWING,
    category_name: 'Mowing',
    rate_cents: 15000,
    is_active: true,
    availability: { days: ['mon', 'wed'] },
    jobs_completed: 0,
    rating_avg: null,
  });
  env.offerings.offerings[0]!.jobs_completed = 7;
  const updated = await put(env, MOWING, { ...valid, rate_cents: 20000, is_active: false });
  expect(updated.status).toBe(200);
  expect(updated.body.offering).toMatchObject({
    rate_cents: 20000,
    is_active: false,
    jobs_completed: 7,
  });
  const kept = await put(env, MOWING, { ...valid, rate_cents: null });
  expect(kept.body.offering).toMatchObject({ rate_cents: null, is_active: false });
  expect(env.offerings.offerings).toHaveLength(1);
});

test('two categories with different rates are listed by category name, only for the owner', async () => {
  const env = setup();
  await put(env, PAINT, { ...valid, rate_cents: 30000 });
  await put(env, MOWING, valid);
  const mine = await call(env, 'GET', '/v1/me/offerings', { token: 'worker' });
  expect(mine.status).toBe(200);
  expect(mine.body.offerings?.map((o) => [o.category_name, o.rate_cents])).toEqual([
    ['Mowing', 15000],
    ['Painting', 30000],
  ]);
  expect((await call(env, 'GET', '/v1/me/offerings', { token: 'other' })).body.offerings).toEqual(
    [],
  );
});

test.each([
  { stored: {}, days: [] },
  { stored: { days: 'mon' }, days: [] },
  { stored: { days: ['wed', 'funday', 'mon', 'wed'] }, days: ['mon', 'wed'] },
])('normalizes stored availability $stored when listing', async ({ stored, days }) => {
  const env = setup();
  expect((await put(env, MOWING, valid)).status).toBe(201);
  env.offerings.offerings[0]!.availability = stored;
  const listed = await call(env, 'GET', '/v1/me/offerings', { token: 'worker' });
  expect(listed.status).toBe(200);
  expect(listed.body.offerings?.[0]?.availability).toEqual({ days });
});

test('the same key replays the first answer, a changed body with that key conflicts', async () => {
  const env = setup();
  const first = await put(env, MOWING, valid, 'same');
  const again = await put(env, MOWING, valid, 'same');
  expect(first.status).toBe(201);
  expect(again.status).toBe(201);
  expect(again.headers.get('Idempotency-Replayed')).toBe('true');
  expect(env.offerings.offerings).toHaveLength(1);
  const changed = await put(env, MOWING, { ...valid, rate_cents: 1 }, 'same');
  expect(changed.status).toBe(409);
});

test('422 without an Idempotency-Key', async () => {
  const body = (await put(setup(), MOWING, valid, null)).body;
  expect(body.error).toMatchObject({
    code: 'validation_failed',
    details: { field: 'idempotency_key' },
  });
});

test.each([
  ['rate_cents', { rate_cents: -1 }],
  ['rate_cents', { rate_cents: 0 }],
  ['rate_cents', { rate_cents: 10.5 }],
  ['rate_cents', { rate_cents: '100' }],
  ['rate_cents', { rate_cents: 100_000_001 }],
  ['currency', { currency: 'USD' }],
  ['base_location', { base_location: { lat: 91, lng: 18 } }],
  ['base_location', { base_location: { lat: -33 } }],
  ['max_distance_km', { max_distance_km: 0 }],
  ['max_distance_km', { max_distance_km: 101 }],
  ['max_distance_km', { max_distance_km: 2.5 }],
  ['availability', { availability: { days: [] } }],
  ['availability', { availability: { days: ['mon', 'funday'] } }],
  ['availability', { availability: ['mon'] }],
  ['is_active', { is_active: 'yes' }],
  ['stars', { stars: 5 }],
  ['jobs_completed', { jobs_completed: 99 }],
])('422 validation_failed names %s for %j', async (field, change) => {
  const env = setup();
  const { status, body } = await put(env, MOWING, { ...valid, ...change });
  expect(status).toBe(422);
  expect(body.error).toMatchObject({ code: 'validation_failed', details: { field } });
  expect(env.offerings.offerings).toHaveLength(0);
});

test('duplicate days are collapsed', async () => {
  const { body } = await put(setup(), MOWING, {
    ...valid,
    availability: { days: ['sun', 'mon', 'sun'] },
  });
  expect(body.offering?.availability).toEqual({ days: ['mon', 'sun'] });
});

test.each([
  ['unknown', '44444444-4444-4444-8444-444444444444'],
  ['inactive', RETIRED],
  ['malformed', 'nope'],
])('404 for a %s category', async (_name, id) => {
  const env = setup();
  const { status, body } = await put(env, id, valid);
  expect(status).toBe(404);
  expect(body.error.code).toBe('not_found');
  expect(env.offerings.offerings).toHaveLength(0);
});
