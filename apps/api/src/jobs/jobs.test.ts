import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemoryJobRepository } from './job.repository.fake';

const NOW = Date.parse('2026-12-08T10:00:00Z');
const OPEN = '11111111-1111-4111-8111-111111111111';
const REVIEW = '22222222-2222-4222-8222-222222222222';
const INACTIVE = '33333333-3333-4333-8333-333333333333';

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['client'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

function setup() {
  const jobs = new InMemoryJobRepository([
    { id: OPEN, name: 'Event setup', needs_review: false },
    { id: REVIEW, name: 'Other', needs_review: true },
    { id: INACTIVE, name: 'Retired', needs_review: false, is_active: false },
  ]);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: 'c1', other: 'c2', worker: 'w1', unverified: 'c3', both: 'b1', ghost: 'nobody' }),
    users: new InMemoryUserRepository([
      user('c1'),
      user('c2'),
      user('w1', { types: ['worker'] }),
      user('c3', { idVerified: false }),
      user('b1', { types: ['client', 'worker'] }),
    ]),
    jobs,
    now: () => NOW,
  }).listen(0, '127.0.0.1');
  return { jobs, server, port: once(server, 'listening').then(() => (server.address() as AddressInfo).port) };
}

interface Body {
  id?: string;
  status?: string;
  categories?: unknown;
  error: { code: string; details: { field?: string } };
  [key: string]: unknown;
}

const open: ReturnType<typeof setup>[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.server.close();
});

const valid = {
  category_id: OPEN,
  title: 'Set out tables',
  description: 'Twenty tables for a school event.',
  starts_at: '2026-12-20T08:00:00Z',
  location: { lat: -33.92, lng: 18.42 },
  address: '1 Fictional Road, Cape Town',
  price_cents: 25000,
  currency: 'ZAR',
  workers_needed: 2,
};

async function call(method: string, path: string, { token, body, key }: { token?: string; body?: unknown; key?: string } = {}, env = setup()) {
  if (!open.includes(env)) open.push(env);
  const response = await fetch(`http://127.0.0.1:${await env.port}${path}`, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(key && { 'Idempotency-Key': key }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: response.status, headers: response.headers, body: (await response.json().catch(() => null)) as Body, env };
}
const post = (body: unknown, token = 'client', env?: ReturnType<typeof setup>, key?: string) =>
  call('POST', '/v1/jobs', { token, body, key }, env);

test('201 open for a normal category, with the client own job back', async () => {
  const { status, body, env } = await post(valid);
  expect(status).toBe(201);
  expect(body).toMatchObject({ ...valid, status: 'open', starts_at: '2026-12-20T08:00:00.000Z' });
  expect(body.id).toBeTruthy();
  expect(env.jobs.jobs).toHaveLength(1);
  expect(env.jobs.jobs[0]?.client_id).toBe('c1');
});

test('201 in_review when the category needs review', async () => {
  const { status, body } = await post({ ...valid, category_id: REVIEW });
  expect(status).toBe(201);
  expect(body.status).toBe('in_review');
});

test.each([
  ['starts_at', { starts_at: '2026-12-08T09:59:00Z' }],
  ['starts_at', { starts_at: 'tomorrow' }],
  ['starts_at', { starts_at: '2030-02-30T08:00:00Z' }],
  ['price_cents', { price_cents: 0 }],
  ['price_cents', { price_cents: 100.5 }],
  ['price_cents', { price_cents: '100' }],
  ['workers_needed', { workers_needed: 0 }],
  ['workers_needed', { workers_needed: 1.5 }],
  ['category_id', { category_id: '44444444-4444-4444-8444-444444444444' }],
  ['category_id', { category_id: INACTIVE }],
  ['category_id', { category_id: 'not-a-uuid' }],
  ['title', { title: '   ' }],
  ['description', { description: undefined }],
  ['address', { address: '' }],
  ['location', { location: { lat: 91, lng: 18 } }],
  ['location', { location: { lat: -33 } }],
  ['currency', { currency: 'USD' }],
])('422 validation_failed names %s for %j', async (field, change) => {
  const { status, body, env } = await post({ ...valid, ...change });
  expect(status).toBe(422);
  expect(body.error).toMatchObject({ code: 'validation_failed', details: { field } });
  expect(JSON.stringify(body)).not.toContain('Fictional Road');
  expect(env.jobs.jobs).toHaveLength(0);
});

test('422 for a body that is not an object', async () => {
  const { status, body } = await post([1]);
  expect(status).toBe(422);
  expect(body.error.details.field).toBe('category_id');
});

test('401 without a token or for an unknown account', async () => {
  expect((await call('POST', '/v1/jobs', { body: valid })).status).toBe(401);
  expect((await post(valid, 'ghost')).status).toBe(401);
  expect((await call('GET', '/v1/categories')).status).toBe(401);
});

test.each([
  ['a worker-only user', 'worker'],
  ['an unverified client', 'unverified'],
])('403 permission_denied for %s, and nothing is saved', async (_name, token) => {
  const { status, body, env } = await post(valid, token);
  expect(status).toBe(403);
  expect(body.error).toMatchObject({ code: 'permission_denied', details: { permission: 'jobs.post', level_required: 2 } });
  expect(env.jobs.jobs).toHaveLength(0);
});

test('a user who is client and worker may post', async () => {
  expect((await post(valid, 'both')).status).toBe(201);
});

test('two requests at once with the same Idempotency-Key post one job', async () => {
  const env = setup();
  const [a, b] = await Promise.all([post(valid, 'client', env, 'k2'), post(valid, 'client', env, 'k2')]);
  expect([a.status, b.status]).toEqual([201, 201]);
  expect(a.body.id).toBe(b.body.id);
  expect(env.jobs.jobs).toHaveLength(1);
});

test('the same Idempotency-Key and body replays the first job; another body is 409', async () => {
  const env = setup();
  const first = await post(valid, 'client', env, 'k1');
  const again = await post(valid, 'client', env, 'k1');
  expect(again.status).toBe(201);
  expect(again.headers.get('idempotency-replayed')).toBe('true');
  expect(again.body).toEqual(first.body);
  expect(env.jobs.jobs).toHaveLength(1);

  const conflict = await post({ ...valid, price_cents: 30000 }, 'client', env, 'k1');
  expect(conflict.status).toBe(409);
  expect(conflict.body.error.code).toBe('idempotency_conflict');
  expect(env.jobs.jobs).toHaveLength(1);

  // The key is per user: another client reusing it posts a new job.
  expect((await post(valid, 'other', env, 'k1')).status).toBe(201);
  expect(env.jobs.jobs).toHaveLength(2);
});

test('GET /v1/categories lists active categories for any signed-in user', async () => {
  const env = setup();
  for (const token of ['client', 'worker', 'unverified']) {
    const { status, body } = await call('GET', '/v1/categories', { token }, env);
    expect(status).toBe(200);
    expect(body.categories).toEqual([
      { id: OPEN, name: 'Event setup', needs_review: false },
      { id: REVIEW, name: 'Other', needs_review: true },
    ]);
  }
});

test('wrong methods are 405', async () => {
  expect((await call('GET', '/v1/jobs', { token: 'client' })).status).toBe(405);
  expect((await call('POST', '/v1/categories', { token: 'client' })).status).toBe(405);
});

test('503 jobs_unavailable when no job repository is wired', async () => {
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: 'c1' }),
    users: new InMemoryUserRepository([user('c1')]),
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/categories`, {
    headers: { Authorization: 'Bearer client' },
  });
  server.close();
  expect(response.status).toBe(503);
});
