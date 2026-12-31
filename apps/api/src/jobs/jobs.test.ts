import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { AI_DRAFT_LIMIT, AI_LIMIT_WINDOW_MS, AI_REASON_MAX_CHARS, AI_REASONS_LIMIT, MAX_APPLICATION_NOTE_LENGTH, MY_APPLICATIONS_LIMIT, PROFILE_PHOTO_READ_TTL_SECONDS, type WeekDay } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import type { AiAdapter } from '../adapters/ai';
import { FakeAiAdapter } from '../adapters/ai.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import type { StorageAdapter } from '../adapters/storage';
import { InMemoryBlockRepository } from '../blocks/block.repository.fake';
import { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import { InMemoryChatRepository } from '../chat/chat.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { InMemoryProfileRepository } from '../profiles/profile.repository.fake';
import { createApiServer } from '../server';
import { InMemoryJobRepository } from './job.repository.fake';
import type { NewJob } from './job.repository';

const NOW = Date.parse('2026-12-08T10:00:00Z');
const OPEN = '11111111-1111-4111-8111-111111111111';
const REVIEW = '22222222-2222-4222-8222-222222222222';
const INACTIVE = '33333333-3333-4333-8333-333333333333';

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['client'],
  idVerified: true,
  phone: `fixture:${id}`,
  emailVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

const samPhotoPath = 'profile-photos/w1/sam.jpg';
const secondPhotoPath = 'profile-photos/b1/second.jpg';
const applicantPhone = '+12025550102';
const clientPhone = '+12025550101';

function setup(storage?: StorageAdapter, ai?: AiAdapter, now = () => NOW, requirements: ConstructorParameters<typeof InMemoryCertificateRepository>[1] = []) {
  const users = new InMemoryUserRepository([
    user('c1'),
    user('c2'),
    user('w1', { types: ['worker'], firstName: 'Sam', photoPath: samPhotoPath }),
    user('w2', { types: ['worker'], idVerified: false }),
    user('w3', { types: ['worker'] }),
    user('w4', { types: ['worker'] }),
    user('worker-without-verification', { types: ['worker'], emailVerified: false }),
    user('c3', { idVerified: false }),
    user('b1', { types: ['client', 'worker'], photoPath: secondPhotoPath }),
    user('s1', { suspended: true }),
  ]);
  const categories = [
    { id: OPEN, name: 'Event setup', needs_review: false },
    { id: REVIEW, name: 'Other', needs_review: true },
    { id: INACTIVE, name: 'Retired', needs_review: false, is_active: false },
  ];
  const offerings = new InMemoryOfferingRepository(categories);
  const blocks = new InMemoryBlockRepository(users);
  const certificates = new InMemoryCertificateRepository(offerings, requirements);
  const jobs = new InMemoryJobRepository(categories, () => NOW, users, offerings.offerings, undefined, blocks, certificates);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ phoneApplicant: applicantPhone, phoneClient: clientPhone, client: 'c1', other: 'c2', worker: 'w1', unverifiedWorker: 'w2', workerWithoutVerification: 'worker-without-verification', unverified: 'c3', both: 'b1', suspended: 's1' }),
    users,
    jobs,
    chats: new InMemoryChatRepository(jobs, users),
    offerings,
    profiles: new InMemoryProfileRepository(users, offerings.offerings),
    storage,
    ai,
    now,
  }).listen(0, '127.0.0.1');
  return { jobs, offerings, users, blocks, certificates, requirements, server, port: once(server, 'listening').then(() => (server.address() as AddressInfo).port) };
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
  currency: 'ZAR' as const,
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

test('posts a limit on applicants, changes it and removes it', async () => {
  const env = setup();
  expect((await post(valid, 'client', env)).body.applicant_cap).toBeNull();
  const { status, body } = await post({ ...valid, applicant_cap: 20 }, 'client', env);
  expect([status, body.applicant_cap]).toEqual([201, 20]);
  const path = `/v1/jobs/${body.id}`;
  const patch = (applicant_cap: unknown) => call('PATCH', path, { token: 'client', body: { applicant_cap } }, env);
  expect((await patch(5)).body.applicant_cap).toBe(5);
  expect((await call('GET', path, { token: 'client' }, env)).body.applicant_cap).toBe(5);
  expect((await patch(null)).body.applicant_cap).toBeNull();
});

test.each([0, 1, 2.5, '20', true, 2_147_483_648])('refuses %s as the limit of a job for 2 workers', async (applicant_cap) => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  const edit = await call('PATCH', `/v1/jobs/${body.id}`, { token: 'client', body: { applicant_cap } }, env);
  for (const result of [await post({ ...valid, applicant_cap }, 'client', env), edit]) {
    expect(result.status).toBe(422);
    expect(result.body.error).toEqual({ code: 'validation_failed', message: expect.any(String), details: { field: 'applicant_cap' } });
  }
  expect(env.jobs.jobs).toMatchObject([{ applicant_cap: null }]);
});

test('more workers than the limit is refused at the limit, and both together are saved', async () => {
  const env = setup();
  const { body } = await post({ ...valid, applicant_cap: 2 }, 'client', env);
  const edit = (change: object) => call('PATCH', `/v1/jobs/${body.id}`, { token: 'client', body: change }, env);
  const refused = await edit({ workers_needed: 3 });
  expect([refused.status, refused.body.error.details]).toEqual([422, { field: 'applicant_cap' }]);
  expect(env.jobs.jobs[0]).toMatchObject({ workers_needed: 2, applicant_cap: 2 });
  expect((await edit({ workers_needed: 3, applicant_cap: 3 })).status).toBe(200);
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
  expect((await post(valid, 'jk_unknown')).status).toBe(401);
  expect((await call('GET', '/v1/categories')).status).toBe(401);
});

test.each([
  ['a worker-only user', 'worker', 'permission_denied'],
  ['an unverified client', 'unverified', 'id_not_verified'],
])('403 %#: %s is refused with %s, and nothing is saved', async (_name, token, code) => {
  const { status, body, env } = await post(valid, token);
  expect(status).toBe(403);
  expect(body.error).toMatchObject({ code, details: { permission: 'jobs.post', level_required: 2 } });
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

test('GET /v1/categories lists active categories and their active requirements for any signed-in user', async () => {
  const env = setup(undefined, undefined, undefined, [
    { id: 'safety', name: 'Safety certificate', categoryId: OPEN, isActive: true },
    { id: 'old', name: 'Old certificate', categoryId: OPEN, isActive: false },
    { id: 'first-aid', name: 'First aid', categoryId: OPEN, isActive: true },
  ]);
  for (const token of ['client', 'worker', 'unverified']) {
    const { status, body } = await call('GET', '/v1/categories', { token }, env);
    expect(status).toBe(200);
    expect(body.categories).toEqual([
      { id: OPEN, name: 'Event setup', needs_review: false, requirements: ['First aid', 'Safety certificate'] },
      { id: REVIEW, name: 'Other', needs_review: true, requirements: [] },
    ]);
  }
});

test('wrong methods are 405', async () => {
  expect((await call('DELETE', '/v1/jobs', { token: 'client' })).status).toBe(405);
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

test('lists only the caller’s jobs newest first and counts non-withdrawn applicants on detail', async () => {
  const env = setup();
  const old = await post(valid, 'client', env);
  env.jobs.jobs[0]!.created_at = '2026-01-01T00:00:00.000Z';
  const latest = await post({ ...valid, category_id: REVIEW }, 'client', env);
  await post(valid, 'other', env);
  env.jobs.applications.push(
    { job_id: old.body.id!, worker_id: 'w1', status: 'pending' },
    { job_id: old.body.id!, worker_id: 'w2', status: 'rejected' },
    { job_id: old.body.id!, worker_id: 'w3', status: 'withdrawn' },
  );
  const list = await call('GET', '/v1/jobs', { token: 'client' }, env);
  expect(list.status).toBe(200);
  expect(list.body.jobs).toMatchObject([
    { id: latest.body.id, status: 'in_review' },
    { id: old.body.id, status: 'open' },
  ]);
  const detail = await call('GET', `/v1/jobs/${old.body.id}`, { token: 'client' }, env);
  expect(detail.status).toBe(200);
  expect(detail.body).toMatchObject({ applicant_count: 2, has_booking: false });
});

test('detail and writes hide non-owned, missing and malformed job IDs', async () => {
  const env = setup();
  const { body } = await post(valid, 'other', env);
  for (const id of [body.id, OPEN, 'malformed']) {
    for (const [method, suffix] of [['GET', ''], ['PATCH', ''], ['POST', '/cancel']]) {
      const result = await call(method!, `/v1/jobs/${id}${suffix}`, { token: 'client' }, env);
      expect(result.status).toBe(404);
      expect(result.body.error.code).toBe('not_found');
    }
  }
});

test('own jobs still require the posting level or role to edit or cancel', async () => {
  const env = setup();
  const saved = await env.jobs.create('c3', { ...valid, currency: 'ZAR', status: 'open' });
  for (const [method, suffix] of [['PATCH', ''], ['POST', '/cancel']]) {
    const result = await call(method!, `/v1/jobs/${saved.id}${suffix}`, { token: 'unverified' }, env);
    expect(result.status).toBe(403);
    expect(result.body.error).toMatchObject({ code: 'id_not_verified', details: { permission: 'jobs.post', level_required: 2 } });
  }
});

test.each([
  ['category_id', OPEN], ['currency', 'ZAR'], ['client_id', 'c1'], ['status', 'open'],
  ['price_cents', 10.5], ['starts_at', '2026-12-01T12:00:00Z'], ['address', ' '], ['body', undefined],
])('rejects an invalid patch field %s without echoing the body', async (field, value) => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  const result = await call('PATCH', `/v1/jobs/${body.id}`, { token: 'client', body: field === 'body' ? {} : { [field]: value } }, env);
  expect(result.status).toBe(422);
  expect(result.body.error).toMatchObject({ code: 'validation_failed', details: { field } });
});

test('edits and cancels an unbooked open job, replaying retries: only the cancellation closes pending applications', async () => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  env.jobs.applications.push(
    { job_id: body.id!, worker_id: 'w1', status: 'pending', shortlisted: true },
    { job_id: body.id!, worker_id: 'w2', status: 'rejected' },
    { job_id: 'another job', worker_id: 'w1', status: 'pending' },
  );
  const path = `/v1/jobs/${body.id}`;
  const input = { token: 'client', body: { title: 'Move tables' }, key: 'edit' };
  const [first, replay] = await Promise.all([call('PATCH', path, input, env), call('PATCH', path, input, env)]);
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ title: 'Move tables', price_cents: valid.price_cents });
  expect(replay.body).toEqual(first.body);
  expect([first, replay].filter((result) => result.headers.get('idempotency-replayed') === 'true')).toHaveLength(1);
  const conflict = await call('PATCH', path, { ...input, body: { title: 'Carry tables' } }, env);
  expect(conflict.status).toBe(409);
  expect(conflict.body.error.code).toBe('idempotency_conflict');
  expect(env.jobs.applications[0]).toMatchObject({ status: 'pending', shortlisted: true });

  const cancelPath = `${path}/cancel`;
  const cancelled = await call('POST', cancelPath, { token: 'client', key: 'cancel' }, env);
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.status).toBe('cancelled');
  const again = await call('POST', cancelPath, { token: 'client', key: 'cancel' }, env);
  expect(again.body).toEqual(cancelled.body);
  expect(again.headers.get('idempotency-replayed')).toBe('true');
  const newKey = await call('POST', cancelPath, { token: 'client', key: 'new' }, env);
  expect(newKey.status).toBe(409);
  expect(newKey.body.error.code).toBe('job_not_open');
  expect(env.jobs.applications).toEqual([
    { job_id: body.id, worker_id: 'w1', status: 'closed', shortlisted: false },
    { job_id: body.id, worker_id: 'w2', status: 'rejected' },
    { job_id: 'another job', worker_id: 'w1', status: 'pending' },
  ]);
});

test.each(['awaiting_payment', 'funded', 'marked_done', 'disputed', 'completed'])('blocks both mutations when a %s booking exists on an open job', async (status) => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  env.jobs.bookings.push({ job_id: body.id!, status });
  const path = `/v1/jobs/${body.id}`;
  expect((await call('GET', path, { token: 'client' }, env)).body.has_booking).toBe(true);
  for (const result of [
    await call('PATCH', path, { token: 'client', body: { title: 'Move tables' } }, env),
    await call('POST', `${path}/cancel`, { token: 'client' }, env),
  ]) {
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('job_not_open');
  }
});

test.each(['cancelled', 'refunded'])('allows both mutations after a %s booking', async (status) => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  env.jobs.bookings.push({ job_id: body.id!, status });
  const path = `/v1/jobs/${body.id}`;
  const detail = await call('GET', path, { token: 'client' }, env);
  expect(detail.status).toBe(200);
  expect(detail.body.has_booking).toBe(false);

  const input = { title: 'Move tables', price_cents: 30000, starts_at: '2026-12-21T08:00:00.000Z' };
  const changed = await call('PATCH', path, { token: 'client', body: input }, env);
  expect(changed.status).toBe(200);
  expect(changed.body).toMatchObject(input);

  const cancelled = await call('POST', `${path}/cancel`, { token: 'client' }, env);
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.status).toBe('cancelled');
});

test('an unbooked job in review can be edited but cannot be cancelled', async () => {
  const env = setup();
  const { body } = await post({ ...valid, category_id: REVIEW }, 'client', env);
  const path = `/v1/jobs/${body.id}`;
  const changed = await call('PATCH', path, { token: 'client', body: { title: 'Move tables' } }, env);
  expect(changed.status).toBe(200);
  expect(changed.body.status).toBe('in_review');
  const cancelled = await call('POST', `${path}/cancel`, { token: 'client' }, env);
  expect(cancelled.status).toBe(409);
  expect(cancelled.body.error.code).toBe('job_not_open');
});

const browse = (query: string, token = 'worker', env?: ReturnType<typeof setup>) =>
  call('GET', `/v1/jobs/open?${query}`, { token }, env);
const point = 'lat=-33.92&lng=18.42';

test('open jobs checks permission before validating query parameters', async () => {
  const { status, body } = await browse('lat=bad', 'client');
  expect(status).toBe(403);
  expect(body.error).toMatchObject({ code: 'permission_denied', details: { permission: 'jobs.browse', level_required: 1 } });
});

test.each([
  ['lat', 'lng=18'],
  ['lat', 'lat=&lng=18'],
  ['lat', 'lat=91&lng=18'],
  ['lat', 'lat=Infinity&lng=18'],
  ['lng', 'lat=-33'],
  ['lng', 'lat=-33&lng=-181'],
  ['lng', 'lat=-33&lng=NaN'],
  ['limit', `${point}&limit=0`],
  ['limit', `${point}&limit=2.5`],
  ['limit', `${point}&limit=101`],
  ['cursor', `${point}&cursor=invalid!`],
  ['cursor', `${point}&cursor=`],
  ['cursor', `${point}&cursor=e30`],
  ['q', `${point}&q=${'a'.repeat(101)}`],
])('open jobs returns a field error for invalid %s (%s)', async (field, query) => {
  const { status, body } = await browse(query);
  expect(status).toBe(422);
  expect(body.error).toMatchObject({ code: 'validation_failed', details: { field } });
});

test('workers get only public job fields, default to 20, and can page or request 100', async () => {
  const env = setup();
  open.push(env);
  const saved = await Promise.all(Array.from({ length: 101 }, () =>
    env.jobs.create('c1', { ...valid, area: 'Gardens', currency: 'ZAR', status: 'open' })));
  const first = await browse(point, 'worker', env);
  expect(first.status).toBe(200);
  expect(first.body.jobs).toHaveLength(20);
  expect(first.body.next_cursor).toEqual(expect.any(String));
  const rows = first.body.jobs as Record<string, unknown>[];
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual([
      'area', 'category_id', 'category_name', 'currency', 'description', 'distance_m', 'id',
      'price_cents', 'starts_at', 'title', 'urgent', 'workers_needed',
    ]);
    expect(row).toMatchObject({ category_name: 'Event setup', urgent: false, distance_m: 0 });
  }
  const cards = await browse(`${point}&view=card`, 'worker', env);
  expect(cards.status).toBe(200);
  expect(cards.body.next_cursor).toBe(first.body.next_cursor);
  expect(cards.body.jobs).toEqual(rows.map((row) => ({
    id: row.id, title: row.title, category_name: row.category_name, starts_at: row.starts_at,
    currency: row.currency, price_cents: row.price_cents, distance_m: row.distance_m, urgent: row.urgent,
    area: row.area,
  })));
  expect((cards.body.jobs as object[])[0]).toHaveProperty('area', 'Gardens');
  const more = await browse(`${point}&cursor=${first.body.next_cursor}`, 'worker', env);
  expect(more.status).toBe(200);
  expect((more.body.jobs as Record<string, unknown>[]).map((row) => row.id))
    .toEqual(saved.map((row) => row.id).sort().slice(20, 40));
  const max = await browse(`${point}&limit=100`, 'worker', env);
  expect(max.status).toBe(200);
  expect(max.body.jobs).toHaveLength(100);
  const last = await browse(`${point}&limit=100&cursor=${max.body.next_cursor}`, 'worker', env);
  expect(last.status).toBe(200);
  expect(last.body.jobs).toHaveLength(1);
  expect(last.body.next_cursor).toBeNull();
});

test.each([
  ['category_id', 'category_id=invalid'],
  ['max_distance_km', 'max_distance_km=101'],
  ['max_distance_km', 'max_distance_km=1.5'],
  ['starts_after', 'starts_after=2026-02-30T08:00:00Z'],
  ['starts_before', 'starts_before=tomorrow'],
  ['starts_before', 'starts_after=2026-12-20T08:00:00Z&starts_before=2026-12-20T08:00:00Z'],
  ['min_price_cents', 'min_price_cents=-1'],
  ['min_price_cents', 'min_price_cents=2147483648'],
])('rejects invalid browse filter %s', async (field, filter) => {
  const result = await browse(`${point}&${filter}`);
  expect(result.status).toBe(422);
  expect(result.body.error).toMatchObject({ code: 'validation_failed', details: { field } });
});

test('each browse filter narrows results and the date bounds include only the lower endpoint', async () => {
  const env = setup();
  open.push(env);
  const base = { ...valid, currency: 'ZAR', status: 'open' } as const;
  const matching = await env.jobs.create('c1', base);
  const other = await env.jobs.create('c1', {
    ...base, category_id: REVIEW, location: { lat: -33, lng: 18.42 },
    starts_at: '2026-12-21T08:00:00Z', price_cents: 10000,
  });
  expect((await browse(point, 'worker', env)).body.jobs).toHaveLength(2);
  for (const [filter, id] of [
    [`category_id=${OPEN}`, matching.id],
    ['max_distance_km=5', matching.id],
    ['starts_after=2026-12-21T08:00:00Z', other.id],
    ['starts_before=2026-12-21T08:00:00Z', matching.id],
    ['min_price_cents=25000', matching.id],
  ]) {
    const result = await browse(`${point}&${filter}`, 'worker', env);
    expect(result.status).toBe(200);
    expect(result.body.jobs).toMatchObject([{ id }]);
  }
});

test('NFR-08 worker detail excludes exact address and coordinates and hides ineligible jobs', async () => {
  const env = setup();
  const saved = await post({ ...valid, area: 'Gardens' }, 'client', env);
  const own = await post(valid, 'both', env);
  const held = await post({ ...valid, category_id: REVIEW }, 'client', env);
  const past = await env.jobs.create('c1', { ...valid, currency: 'ZAR', status: 'open', starts_at: '2026-12-08T09:00:00Z' });
  const detail = (id: string, token = 'worker', query = point) =>
    call('GET', `/v1/jobs/open/${id}?${query}`, { token }, env);
  const result = await detail(saved.body.id!);
  expect(result.status).toBe(200);
  const job = result.body.job as Record<string, unknown>;
  expect(job).toMatchObject({ id: saved.body.id, area: 'Gardens', client_rating: null, distance_m: 0 });
  for (const key of ['address', 'location', 'lat', 'lng', 'client_id']) expect(job).not.toHaveProperty(key);
  const otherWorker = await detail(saved.body.id!, 'both');
  expect(otherWorker.status).toBe(200);
  expect(otherWorker.body.job).toEqual(job);
  const anonymous = await detail(saved.body.id!, '');
  expect(anonymous.status).toBe(401);
  expect(anonymous.body).not.toHaveProperty('job');
  expect(JSON.stringify(anonymous.body)).not.toContain(valid.address);
  expect((await detail(saved.body.id!, 'client', '')).status).toBe(403);
  expect((await detail(saved.body.id!, 'worker', 'lng=18')).body.error.details.field).toBe('lat');
  for (const [id, token] of [[OPEN, 'worker'], ['bad', 'worker'], [own.body.id!, 'both'], [held.body.id!, 'worker'], [past.id, 'worker']] as const) {
    const missing = await detail(id, token);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('not_found');
  }
});

test('post and patch store trimmed area, clear it on blank, and reject overlong values', async () => {
  const env = setup();
  const saved = await post({ ...valid, area: ' Gardens  ' }, 'client', env);
  expect(saved.body.area).toBe('Gardens');
  const path = `/v1/jobs/${saved.body.id}`;
  const patch = (area: string) => call('PATCH', path, { token: 'client', body: { area } }, env);
  expect((await patch('  Sea Point ')).body.area).toBe('Sea Point');
  expect((await call('GET', path, { token: 'client' }, env)).body.area).toBe('Sea Point');
  expect((await call('GET', '/v1/jobs', { token: 'client' }, env)).body.jobs).toMatchObject([{ area: 'Sea Point' }]);
  expect((await patch('   ')).body.area).toBeNull();
  for (const result of [await post({ ...valid, area: 'a'.repeat(81) }, 'client', env), await patch('a'.repeat(81))]) {
    expect(result.status).toBe(422);
    expect(result.body.error).toMatchObject({ code: 'validation_failed', details: { field: 'area' } });
  }
});

const offeringPreview = { rate_cents: 12000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.75 };

test('FR-10 lists only non-withdrawn applicants: pending, then hired, then rejected', async () => {
  const storage = new FakeStorageAdapter();
  const signedUrl = await storage.signedReadUrl(samPhotoPath, PROFILE_PHOTO_READ_TTL_SECONDS);
  const sign = vi.spyOn(storage, 'signedReadUrl').mockImplementation(async (path) => {
    if (path === secondPhotoPath) throw new Error('signing failed');
    return signedUrl;
  });
  const { env, body } = await post(valid, 'client', setup(storage));
  const noRate = { ...offeringPreview, rate_cents: null, rating_avg: null, jobs_completed: 0 };
  const older = '2026-12-08T08:00:00.000Z';
  const newer = '2026-12-08T09:00:00.000Z';
  const laterId = '22222222-2222-4222-8222-222222222222';
  const earlierId = '11111111-1111-4111-8111-111111111111';
  const oldestId = '33333333-3333-4333-8333-333333333333';
  const seeds = [
    { worker: 'w1', id: laterId, date: newer, status: 'pending', note: 'I can help.', offering: offeringPreview },
    { worker: 'w2', id: earlierId, date: newer, status: 'rejected', note: null, offering: noRate },
    { worker: 'b1', id: oldestId, date: older, status: 'hired', note: null, offering: offeringPreview },
    { worker: 'w3', id: '44444444-4444-4444-8444-444444444444', date: older, status: 'withdrawn', note: null, offering: offeringPreview },
  ];
  for (const { worker, id, date, status, note, offering } of seeds) {
    env.jobs.seedOffering(worker, OPEN, offering);
    expect(await env.jobs.apply(worker, body.id!, note)).toMatchObject({ status: 'pending' });
    Object.assign(env.jobs.applications.at(-1)!, { id, created_at: date, status });
  }

  const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token: 'client' }, env);
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.body).toEqual({ applicants: [
    { application_id: laterId, shortlisted: false, status: 'pending', note: 'I can help.', applied_at: newer,
      worker: { id: 'w1', first_name: 'Sam', id_verified: true, photo_url: signedUrl }, offering: offeringPreview, reason: rulesApplicantReason },
    { application_id: oldestId, shortlisted: false, status: 'hired', note: null, applied_at: older,
      worker: { id: 'b1', first_name: null, id_verified: true, photo_url: null }, offering: offeringPreview, reason: rulesApplicantReason },
    { application_id: earlierId, shortlisted: false, status: 'rejected', note: null, applied_at: newer,
      worker: { id: 'w2', first_name: null, id_verified: false, photo_url: null }, offering: noRate,
      reason: { source: 'rules', code: 'new_worker', params: {} } },
  ] });
  expect(sign.mock.calls).toEqual([
    [samPhotoPath, PROFILE_PHOTO_READ_TTL_SECONDS],
    [secondPhotoPath, PROFILE_PHOTO_READ_TTL_SECONDS],
  ]);
});

test('FR-21 account, applicant, public profile and job reads omit the other user’s phone', async () => {
  const env = setup();
  open.push(env);
  const client = await env.users.findOrCreateByPhone(clientPhone);
  Object.assign(client, { types: ['client'], detailsComplete: true, idVerified: true });
  const worker = await env.users.findOrCreateByPhone(applicantPhone);
  Object.assign(worker, { types: ['worker'], detailsComplete: true, idVerified: true, emailVerified: true });
  const job = await env.jobs.create(client.id, { ...valid, currency: 'ZAR', status: 'open' });
  env.jobs.seedOffering(worker.id, OPEN, offeringPreview);
  expect(await env.jobs.apply(worker.id, job.id, null)).toMatchObject({ status: 'pending' });

  const applicants = await call('GET', `/v1/jobs/${job.id}/applicants`, { token: 'phoneClient' }, env);
  expect(applicants.status).toBe(200);
  expect(JSON.stringify(applicants.body)).not.toContain(applicantPhone);
  expect(applicants.body.applicants).toMatchObject([{ worker: { id: worker.id } }]);

  for (const [path, token, privatePhone] of [
    ['/v1/me', 'phoneClient', applicantPhone],
    [`/v1/workers/${worker.id}/profile`, 'phoneClient', applicantPhone],
    [`/v1/jobs/${job.id}`, 'phoneClient', applicantPhone],
    [`/v1/jobs/open?${point}`, 'phoneApplicant', clientPhone],
    [`/v1/jobs/open/${job.id}?${point}`, 'phoneApplicant', clientPhone],
  ] as const) {
    const result = await call('GET', path, { token }, env);
    expect(result.status, path).toBe(200);
    expect(JSON.stringify(result.body)).not.toContain(privatePhone);
  }
});

test('FR-26 ranks pending applicants by score, the same way on every call', async () => {
  const { env, body } = await post(valid);
  const seeds = [
    ['w1', { distanceKm: 20 }], ['w2', { distanceKm: 1 }], ['b1', { distanceKm: 10 }], ['w3', { distanceKm: 24 }],
  ] as const;
  for (const [worker, facts] of seeds) {
    env.jobs.seedOffering(worker, OPEN, offeringPreview, true, facts);
    await env.jobs.apply(worker, body.id!, null);
  }
  env.jobs.seedOffering('w4', OPEN, offeringPreview, true, { distanceKm: 5, availableDays: [] }); // unavailable: scores zero
  await env.jobs.apply('w4', body.id!, null);

  const order = async () => {
    const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token: 'client' }, env);
    return (result.body.applicants as { worker: { id: string } }[]).map((card) => card.worker.id);
  };
  expect(await order()).toEqual(['w2', 'b1', 'w1', 'w3', 'w4']);
  expect(await order()).toEqual(await order());
});

test('FR-10 returns a null applicant photo when storage is unavailable', async () => {
  const { env, body } = await post(valid);
  env.jobs.seedOffering('w1', OPEN, offeringPreview);
  await env.jobs.apply('w1', body.id!, null);

  const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token: 'client' }, env);
  expect(result.status).toBe(200);
  expect(result.body.applicants).toMatchObject([{ worker: { id: 'w1', photo_url: null } }]);
});

test('FR-10 returns an empty applicant list for an own job with no applications', async () => {
  const { env, body } = await post(valid);
  const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token: 'client' }, env);
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ applicants: [] });
});

test('FR-10 denies workers, unverified clients and suspended clients before looking up the job', async () => {
  const { env, body } = await post(valid);
  const findOwn = vi.spyOn(env.jobs, 'findOwn');
  for (const token of ['worker', 'unverified', 'suspended']) {
    const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token }, env);
    expect(result.status).toBe(403);
    expect(result.body.error).toMatchObject(token === 'suspended'
      ? { code: 'account_suspended' }
      : { code: token === 'unverified' ? 'id_not_verified' : 'permission_denied', details: { permission: 'applicants.review', level_required: 2 } });
  }
  expect(findOwn).not.toHaveBeenCalled();
});

test('FR-10 hides applicant lists for another client, unknown IDs, and malformed IDs', async () => {
  const storage = new FakeStorageAdapter();
  const sign = vi.spyOn(storage, 'signedReadUrl');
  const { env, body } = await post(valid, 'other', setup(storage));
  env.jobs.seedOffering('w1', OPEN, offeringPreview);
  await env.jobs.apply('w1', body.id!, null);
  for (const id of [body.id, OPEN, 'malformed']) {
    const result = await call('GET', `/v1/jobs/${id}/applicants`, { token: 'client' }, env);
    expect(result.status).toBe(404);
    expect(result.body.error.code).toBe('not_found');
    expect(result.body).toEqual({ error: expect.objectContaining({ code: 'not_found' }) });
  }
  expect(sign).not.toHaveBeenCalled();
});

test('FR-10 requires a signed-in caller and supports only GET', async () => {
  const { env, body } = await post(valid);
  const path = `/v1/jobs/${body.id}/applicants`;
  const signedOut = await call('GET', path, {}, env);
  expect(signedOut.status).toBe(401);
  expect(signedOut.body.error.code).toBe('unauthenticated');
  const postResult = await call('POST', path, { token: 'client' }, env);
  expect(postResult.status).toBe(405);
  expect(postResult.body.error.code).toBe('method_not_allowed');
  expect(postResult.headers.get('allow')).toBe('GET');
});

async function applicationFixture() {
  const { env, body } = await post(valid);
  const job = env.jobs.jobs[0]!;
  const apply = (noteBody: unknown = {}, key = 'apply', token = 'worker', id = body.id!) =>
    call('POST', `/v1/jobs/${id}/applications`, { token, body: noteBody, key }, env);
  const detail = () => call('GET', `/v1/jobs/open/${job.id}?lat=-33.92&lng=18.42`, { token: 'worker' }, env);
  const seedOffering = (categoryId = OPEN, active = true) => env.jobs.seedOffering('w1', categoryId, offeringPreview, active);
  return { env, job, apply, detail, seedOffering };
}

test('FR-09 with a limit of 2 the third worker is told that applications are closed', async () => {
  const { env, job, apply, detail, seedOffering } = await applicationFixture();
  seedOffering();
  job.applicant_cap = 2;
  env.jobs.applications.push(
    { job_id: job.id, worker_id: 'w3', status: 'pending' }, { job_id: job.id, worker_id: 'w4', status: 'rejected' },
  );
  const closed = (await detail()).body.job;
  expect(closed).toMatchObject({ applied: false, applications_closed: true });
  for (const field of ['applicant_cap', 'applicant_count']) expect(closed).not.toHaveProperty(field);
  const refused = await apply();
  expect([refused.status, refused.body.error.code]).toEqual([409, 'applications_closed']);
  const draft = await call('POST', `/v1/jobs/${job.id}/draft-note`, { token: 'worker' }, env);
  expect(draft.body.error.code).toBe('applications_closed');

  env.jobs.applications[0]!.status = 'withdrawn';
  expect((await detail()).body.job).toMatchObject({ applications_closed: false });
  expect((await apply({}, 'again')).status).toBe(201);
  expect((await detail()).body.job).toMatchObject({ applied: true, applications_closed: true });
  expect((await apply({}, 'twice')).body.error.code).toBe('already_applied');
  expect((await call('POST', `/v1/jobs/${job.id}/draft-note`, { token: 'worker' }, env)).body.error.code).toBe('already_applied');
});

test('applying requires a verified address before an application is created', async () => {
  const { env, apply } = await applicationFixture();
  env.jobs.seedOffering('worker-without-verification', OPEN, offeringPreview);
  const result = await apply({}, 'unverified', 'workerWithoutVerification');
  expect(result.status).toBe(403);
  expect(result.body.error.code).toBe('email_unverified');
  expect(env.jobs.applications).toHaveLength(0);
});

test('applying requires a phone before an application is created', async () => {
  const { env, apply, seedOffering } = await applicationFixture();
  env.users.users.find(({ id }) => id === 'w1')!.phone = null;
  seedOffering();
  const result = await apply();
  expect(result.status).toBe(403);
  expect(result.body.error.code).toBe('phone_required');
  expect(env.jobs.applications).toHaveLength(0);
});

test('a saved worker offering appears on job detail and allows applying', async () => {
  const { env, apply, detail } = await applicationFixture();
  expect((await detail()).body.job).toMatchObject({ my_offering: null });
  const saved = await call('PUT', `/v1/me/offerings/${OPEN}`, {
    token: 'worker',
    key: 'save-offering',
    body: {
      rate_cents: 12000,
      currency: 'ZAR',
      base_location: valid.location,
      max_distance_km: 25,
      availability: { days: ['mon'] },
    },
  }, env);
  expect(saved.status).toBe(201);
  expect((await detail()).body.job).toMatchObject({
    my_offering: { rate_cents: 12000, currency: 'ZAR', jobs_completed: 0, rating_avg: null },
  });
  expect((await apply()).status).toBe(201);
});

test('refuses an apply request with no readable JSON body, so a bad note is never dropped silently', async () => {
  const { env, job, seedOffering } = await applicationFixture();
  seedOffering();
  const result = await call('POST', `/v1/jobs/${job.id}/applications`, { token: 'worker', key: 'bare' }, env);
  expect(result.status).toBe(422);
  expect(result.body.error?.details).toMatchObject({ field: 'body' });
  expect(env.jobs.applications).toHaveLength(0);
});

test('creates a private pending application, replays it and rejects duplicates even after withdrawal', async () => {
  const { apply, job, env, detail, seedOffering } = await applicationFixture();
  expect((await detail()).body.job).toMatchObject({ applied: false, my_offering: null });
  seedOffering();
  expect((await detail()).body.job).toMatchObject({ applied: false, my_offering: offeringPreview });
  const input = { note: '  I can help.  ' };
  const first = await apply(input);
  expect(first.status).toBe(201);
  expect(first.body).toEqual({ application: {
    id: expect.any(String), job_id: job.id, status: 'pending', note: 'I can help.', created_at: expect.any(String),
  } });
  const replay = await apply(input);
  expect(replay.status).toBe(201);
  expect(replay.body).toEqual(first.body);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect((await apply({ note: 'Different' })).body.error?.code).toBe('idempotency_conflict');
  expect(env.jobs.applications).toHaveLength(1);
  env.jobs.applications[0]!.status = 'withdrawn';
  const duplicate = await apply(input, 'second-key');
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.error?.code).toBe('already_applied');
  expect((await detail()).body.job).toMatchObject({ applied: true, my_offering: offeringPreview });
});

test('denies clients and unverified workers before looking up a job or validating input', async () => {
  const { apply, env } = await applicationFixture();
  const lookup = vi.spyOn(env.jobs.jobs, 'find');
  for (const token of ['client', 'unverifiedWorker']) {
    for (const id of [undefined, 'bad-id']) {
      const result = await apply({ note: 42 }, 'denied', token, id);
      expect(result.status).toBe(403);
      expect(result.body.error).toMatchObject({
        code: token === 'client' ? 'permission_denied' : 'id_not_verified', details: { permission: 'applications.create', level_required: 2 },
      });
    }
  }
  expect(lookup).not.toHaveBeenCalled();
  expect(env.jobs.applications).toHaveLength(0);
});

test.each([
  ['closed', { status: 'cancelled' }, 'job_not_open'],
  ['started', { starts_at: new Date(NOW).toISOString() }, 'job_not_open'],
  ['paused', { accepting_applications: false }, 'applications_closed'],
  ['missing offering in the category', {}, 'offering_missing'],
] as const)('returns the business error for %s', async (_label, changes, code) => {
  const { apply, job, seedOffering } = await applicationFixture();
  Object.assign(job, changes);
  seedOffering(code === 'offering_missing' ? REVIEW : OPEN);
  const result = await apply();
  expect(result.status).toBe(409);
  expect(result.body.error?.code).toBe(code);
});

test('ignores an inactive offering for the job category', async () => {
  const { apply, detail, seedOffering } = await applicationFixture();
  seedOffering(OPEN, false);
  expect((await detail()).body.job).toMatchObject({ my_offering: null });
  expect((await apply()).body.error?.code).toBe('offering_missing');
});

test('does not expose own, unknown or malformed job IDs', async () => {
  const { apply, job, seedOffering } = await applicationFixture();
  job.client_id = 'w1';
  seedOffering();
  for (const id of [job.id, INACTIVE, 'bad-id']) {
    const result = await apply({}, 'key', 'worker', id);
    expect(result.status).toBe(404);
    expect(result.body.error?.code).toBe('not_found');
  }
});

test.each([
  [{ note: 'x'.repeat(501) }, 'note'],
  [{ note: 42 }, 'note'],
  [{ note: null }, 'note'],
  [{ extra: 'secret' }, 'extra'],
])('returns a validation field for an invalid application body', async (body, field) => {
  const { apply } = await applicationFixture();
  const result = await apply(body);
  expect(result.status).toBe(422);
  expect(result.body.error).toEqual({
    code: 'validation_failed', message: expect.any(String), details: { field },
  });
});

test.each([{}, { note: '   ' }])('stores a missing or blank note as null', async (body) => {
  const { apply, seedOffering } = await applicationFixture();
  seedOffering();
  expect((await apply(body)).body.application).toMatchObject({ note: null });
});

const recommendations = '/v1/recommendations/jobs';
const offering = { rate_cents: null, currency: 'ZAR', jobs_completed: 0, rating_avg: null };

test('Browse and For you leave out a job that has reached its limit, and its link still opens', async () => {
  const env = setup();
  env.jobs.seedOffering('b1', OPEN, offering, true, {}, valid.location);
  const { body } = await post({ ...valid, applicant_cap: 2 }, 'client', env);
  const ids = async (path: string) =>
    ((await call('GET', path, { token: 'both' }, env)).body.jobs as { id: string }[]).map(({ id }) => id);
  const lists = ['/v1/jobs/open?lat=-33.92&lng=18.42', recommendations];
  for (const path of lists) expect(await ids(path)).toEqual([body.id]);
  for (const worker_id of ['w3', 'w4']) env.jobs.applications.push({ job_id: body.id!, worker_id, status: 'pending' });
  for (const path of lists) expect(await ids(path)).toEqual([]);
  const link = await call('GET', `/v1/jobs/open/${body.id}?lat=-33.92&lng=18.42`, { token: 'both' }, env);
  expect(link.body.job).toMatchObject({ applications_closed: true });

  for (const applicant_cap of [3, 2, null]) {
    await call('PATCH', `/v1/jobs/${body.id}`, { token: 'client', body: { applicant_cap } }, env);
    for (const path of lists) expect(await ids(path)).toEqual(applicant_cap === 2 ? [] : [body.id]);
  }
});

test('recommendations require a signed-in worker', async () => {
  expect((await call('GET', recommendations)).status).toBe(401);
  const { status, body } = await call('GET', recommendations, { token: 'client' });
  expect(status).toBe(403);
  expect(body.error).toMatchObject({
    code: 'permission_denied', details: { permission: 'recommendations.view', level_required: 1 },
  });
});

test('recommendations rank across active categories and return only eligible public job rows', async () => {
  const env = setup();
  const { jobs } = env;
  const seed = (change: Partial<NewJob> = {}, owner = 'c1') =>
    jobs.create(owner, { ...valid, currency: 'ZAR', status: 'open', ...change });
  jobs.seedOffering('b1', OPEN, offering, true, { availableDays: ['sun'], maxDistanceKm: 5 }, valid.location);
  jobs.seedOffering('b1', REVIEW, { ...offering, rating_avg: 5, jobs_completed: 10 }, true, {}, valid.location);
  jobs.seedOffering('b1', INACTIVE, offering, false);

  const farther = await seed({ location: { ...valid.location, lat: -33.91 } });
  const best = await seed({ category_id: REVIEW, starts_at: '2026-12-21T08:00:00Z' });
  await seed({ location: { lat: -34, lng: 18.42 } });
  await seed({ starts_at: '2026-12-21T08:00:00Z' });
  await seed({}, 'b1');
  await seed({ status: 'in_review' });
  await seed({ starts_at: '2026-12-07T08:00:00Z' });
  await seed({ category_id: INACTIVE });
  const closed = await seed();
  jobs.jobs.find(({ id }) => id === closed.id)!.accepting_applications = false;
  const applied = await seed();
  jobs.applications.push({ worker_id: 'b1', job_id: applied.id, status: 'withdrawn' });

  const { status, body } = await call('GET', recommendations, { token: 'both' }, env);
  expect(status).toBe(200);
  expect(body).toEqual({ jobs: [best, farther].map((job, index) => ({
    id: job.id, category_id: job.category_id, category_name: index === 0 ? 'Other' : 'Event setup',
    title: job.title, description: job.description, starts_at: job.starts_at,
    currency: job.currency, price_cents: job.price_cents, workers_needed: job.workers_needed,
    area: null, urgent: false, distance_m: index === 0 ? 0 : 1000, requirements: [],
    reason: { source: 'rules', code: 'near_you', params: { distance_m: index === 0 ? 0 : 1000 } },
  })) });
  const cards = await call('GET', `${recommendations}?view=card`, { token: 'both' }, env);
  expect(cards.status).toBe(200);
  expect(cards.body.jobs).toEqual((body.jobs as Record<string, unknown>[]).map((row) => ({
    id: row.id, title: row.title, category_name: row.category_name, starts_at: row.starts_at,
    currency: row.currency, price_cents: row.price_cents, distance_m: row.distance_m,
    urgent: row.urgent, reason: row.reason, requirements: row.requirements, area: row.area,
  })));
  expect((cards.body.jobs as object[])[0]).toHaveProperty('area', null);
  expect((await call('GET', recommendations, { token: 'unverifiedWorker' }, env)).body).toEqual({ jobs: [] });
});

test('recommendations rank certificate-ready jobs first and omit clients blocked in either direction', async () => {
  const requirement = { id: randomUUID(), name: 'First aid certificate' };
  const env = setup();
  env.requirements.push(
    { ...requirement, categoryId: OPEN, isActive: true },
    { id: randomUUID(), name: 'Retired certificate', categoryId: OPEN, isActive: false },
  );
  const { jobs, blocks, certificates } = env;
  for (const category of [OPEN, REVIEW]) jobs.seedOffering('w1', category, offering, true, {}, valid.location);
  const seed = (owner: string, change: Partial<NewJob> = {}) =>
    jobs.create(owner, { ...valid, status: 'open', ...change });
  const near = await seed('c1');
  const far = await seed('c1', { category_id: REVIEW, location: { ...valid.location, lat: -33.91 } });
  await seed('c2');
  await seed('b1');
  expect(await blocks.set('w1', 'c2', true)).toBe(true);
  expect(await blocks.set('b1', 'w1', true)).toBe(true);

  for (const status of ['needed', 'pending', 'approved'] as const) {
    if (status !== 'needed') certificates.certificates.set(`w1:${requirement.id}`, {
      status, submittedAt: new Date(NOW).toISOString(), rejectionReason: null,
    });
    const nearby = { id: near.id, distance_m: 0, requirements: [{ ...requirement, status }] };
    const farther = { id: far.id, distance_m: 1000, requirements: [] };
    for (const view of ['', '?view=card']) {
      const result = await call('GET', recommendations + view, { token: 'worker' }, env);
      expect(result.status).toBe(200);
      expect(result.body.jobs).toMatchObject(status === 'approved' ? [nearby, farther] : [farther, nearby]);
      for (const row of result.body.jobs as object[]) expect(row).not.toHaveProperty('client_id');
    }
  }
});

test('recommendations use the saved offering distance and available days', async () => {
  const env = setup();
  const { jobs, offerings } = env;
  const save = (max_distance_km: number, days: WeekDay[]) => offerings.save('w1', OPEN, {
    rate_cents: null, currency: 'ZAR', base_location: valid.location, max_distance_km, availability: { days },
  });
  const seed = (lat: number, day: number) => jobs.create('c1', {
    ...valid, currency: 'ZAR', status: 'open',
    location: { ...valid.location, lat }, starts_at: `2026-12-${day}T08:00:00Z`,
  });
  const nearbyTuesday = await seed(-33.91, 15);
  await seed(-33.91, 16); // About 1 km away on Wednesday.
  await seed(-33.83, 15); // About 10 km away on Tuesday.
  await seed(-33.83, 16); // About 10 km away on Wednesday.
  const fartherWednesday = await seed(-33.65, 16); // About 30 km away.

  await save(2, ['tue']);
  const narrow = await call('GET', recommendations, { token: 'worker' }, env);
  expect(narrow.status).toBe(200);
  expect(narrow.body.jobs).toEqual([expect.objectContaining({ id: nearbyTuesday.id })]);

  await save(50, []);
  const wide = await call('GET', recommendations, { token: 'worker' }, env);
  expect(wide.status).toBe(200);
  expect(wide.body.jobs).toContainEqual(expect.objectContaining({ id: fartherWednesday.id, distance_m: 30000 }));
});

test('recommendations cap the list at 20 and break score ties by start time and id', async () => {
  const env = setup();
  env.jobs.seedOffering('w1', OPEN, offering);
  const later = await env.jobs.create('c1', { ...valid, currency: 'ZAR', status: 'open', starts_at: '2026-12-22T08:00:00Z' });
  const earlier = await Promise.all(Array.from({ length: 22 }, () =>
    env.jobs.create('c1', { ...valid, currency: 'ZAR', status: 'open' })));
  const { status, body } = await call('GET', recommendations, { token: 'worker' }, env);
  expect(status).toBe(200);
  const ids = (body.jobs as { id: string }[]).map(({ id }) => id);
  expect(ids).toEqual(earlier.map(({ id }) => id).sort().slice(0, 20));
  expect(ids).not.toContain(later.id);
});

const rulesApplicantReason = { source: 'rules', code: 'close_by', params: { distance_m: 0 } };
const noApplicants = { applicantReasons: async () => ({}), draftNote: async () => '' };

async function reasonFixture(ai?: AiAdapter) {
  const env = setup(undefined, ai);
  env.jobs.seedOffering('w1', OPEN, offering);
  for (let day = 20; day < 23; day++) // Equal scores, so the order follows start time.
    await env.jobs.create('c1', { ...valid, currency: 'ZAR', status: 'open', starts_at: `2026-12-${day}T08:00:00Z` });
  return env;
}
type RecommendedBody = { jobs: { id: string; reason: unknown }[] };
const rulesReason = { source: 'rules', code: 'near_you', params: { distance_m: 0 } };
const fetchJobs = async (env: Awaited<ReturnType<typeof reasonFixture>>) =>
  (await call('GET', recommendations, { token: 'worker' }, env)).body as unknown as RecommendedBody & { error?: unknown };

test('recommendations give rules reasons when no AI adapter is configured', async () => {
  const { jobs } = await fetchJobs(await reasonFixture());
  expect(jobs).toHaveLength(3);
  for (const job of jobs) expect(job.reason).toEqual(rulesReason);
});

test('recommendations use AI reasons, keep the order and pass the AI no personal data', async () => {
  const fake = new FakeAiAdapter();
  let on = false;
  const ai = { ...noApplicants, jobReasons: (input: Parameters<AiAdapter['jobReasons']>[0]) =>
    on ? fake.jobReasons(input) : Promise.reject(new Error('off')) } as AiAdapter;
  const env = await reasonFixture(ai);
  const rules = (await fetchJobs(env)).jobs.map(({ id }) => id);
  on = true;
  const { jobs } = await fetchJobs(env);
  expect(jobs.map(({ id }) => id)).toEqual(rules);
  for (const job of jobs) expect(job.reason).toEqual({ source: 'ai', text: 'A good fit for your Event setup work' });
  expect(fake.calls).toHaveLength(1);
  const sent = JSON.stringify(fake.calls[0]);
  for (const secret of ['Fictional Road', 'Twenty tables', 'Sam', '"lat"', 'starts_at'])
    expect(sent).not.toContain(secret);
  expect(fake.calls[0]!.worker).toEqual({ categories: ['Event setup'] });
  expect(Object.keys(fake.calls[0]!.jobs[0]!).sort())
    .toEqual(['category', 'currency', 'distance_m', 'id', 'price_cents', 'title']);
});

test('recommendations fall back to rules when the AI fails, is slow or returns junk', async () => {
  const throwing = { ...noApplicants, jobReasons: async () => { throw new Error('provider down'); } };
  const slow = { ...noApplicants, jobReasons: () => new Promise<Record<string, string>>(() => {}) };
  for (const ai of [throwing, slow]) {
    const { jobs } = await fetchJobs(await reasonFixture(ai));
    expect(jobs).toHaveLength(3);
    for (const job of jobs) expect(job.reason).toEqual(rulesReason);
  }
  const byPosition = (...texts: unknown[]) => ({
    ...noApplicants,
    jobReasons: async ({ jobs }: Parameters<AiAdapter['jobReasons']>[0]) =>
      Object.fromEntries(jobs.map(({ id }, index) => [id, texts[index] as string])),
  });
  const junk = byPosition('two\nlines', 'x'.repeat(AI_REASON_MAX_CHARS + 1), 42);
  for (const job of (await fetchJobs(await reasonFixture(junk))).jobs) expect(job.reason).toEqual(rulesReason);
  const mixed = (await fetchJobs(await reasonFixture(byPosition('  Close by  ')))).jobs;
  expect(mixed.map(({ reason }) => reason)).toEqual([{ source: 'ai', text: 'Close by' }, rulesReason, rulesReason]);
}, 15_000);

test('recommendations return jobs_unavailable when the repository cannot read jobs', async () => {
  const env = setup();
  vi.spyOn(env.jobs, 'listRecommendationCandidates').mockRejectedValueOnce(new Error('database unavailable'));
  const { status, body } = await call('GET', recommendations, { token: 'worker' }, env);
  expect(status).toBe(503);
  expect(body.error.code).toBe('jobs_unavailable');
});

async function shortlistFixture() {
  const { env, job, apply, detail, seedOffering } = await applicationFixture();
  seedOffering();
  const { body } = await apply();
  const id = (body.application as { id: string }).id;
  const write = (body: unknown, key?: string, token = 'client', target = id) =>
    call('POST', `/v1/applications/${target}/shortlist`, { token, body, key }, env);
  const read = () => call('GET', `/v1/jobs/${job.id}/applicants`, { token: 'client' }, env);
  return { env, id, write, read, detail };
}

test('shortlist sets and clears the persisted flag, with safe retry', async () => {
  const { id, write, read } = await shortlistFixture();
  expect((await read()).body.applicants).toMatchObject([{ shortlisted: false }]);
  const add = { shortlisted: true };
  const saved = await write(add, 'add');
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ application: { id, shortlisted: true } });
  expect((await write(add, 'same-value')).status).toBe(200);
  expect((await read()).body.applicants).toMatchObject([{ shortlisted: true }]);
  expect((await write({ shortlisted: false }, 'add')).body.error.code).toBe('idempotency_conflict');
  const removed = await write({ shortlisted: false }, 'remove');
  expect(removed.body).toEqual({ application: { id, shortlisted: false } });
  expect((await write(add, 'add')).headers.get('idempotency-replayed')).toBe('true');
  expect((await read()).body.applicants).toMatchObject([{ shortlisted: false }]);
});

test('shortlist hides missing and cross-client applications and checks verification', async () => {
  const { id, write } = await shortlistFixture();
  for (const [target, token] of [[id, 'other'], ['bad-id', 'client'], [OPEN, 'client']]) {
    const result = await write({ shortlisted: true }, 'key', token, target);
    expect(result.status).toBe(404);
    expect(result.body.error.code).toBe('not_found');
  }
  expect((await write({ shortlisted: true }, 'denied', 'unverified')).status).toBe(403);
});

test('shortlist requires a key and exactly one boolean field', async () => {
  const { write } = await shortlistFixture();
  expect((await write({ shortlisted: true })).body.error.details.field).toBe('idempotency_key');
  for (const body of [{}, [], { shortlisted: 'true' }, { shortlisted: true, status: 'pending' }]) {
    const result = await write(body, 'key');
    expect(result.status).toBe(422);
    expect(result.body.error.code).toBe('validation_failed');
  }
});

test.each(['hired', 'rejected', 'withdrawn'] as const)('shortlist refuses a %s application', async (status) => {
  const { env, id, write } = await shortlistFixture();
  env.jobs.applications.find((row) => row.id === id)!.status = status;
  const result = await write({ shortlisted: true }, 'key');
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('application_not_pending');
});

test('reject saves the outcome, clears the shortlist and safely accepts retries', async () => {
  const { env, id, write, read } = await shortlistFixture();
  const reject = (body: unknown, key: string) =>
    call('POST', `/v1/applications/${id}/reject`, { token: 'client', key, body }, env);
  await write({ shortlisted: true }, 'shortlist');
  expect((await reject({}, 'shortlist')).body.error.code).toBe('idempotency_conflict');
  const saved = await reject(undefined, 'reject');
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ application: { id, status: 'rejected' } });
  expect((await reject({}, 'reject')).headers.get('idempotency-replayed')).toBe('true');
  expect((await reject({}, 'new-key')).body).toEqual(saved.body);
  expect((await read()).body.applicants).toMatchObject([{ status: 'rejected', shortlisted: false }]);
});

test('reject checks ownership, verification, keys, input and pending status', async () => {
  const { env, id } = await shortlistFixture();
  const reject = (body: unknown, key?: string, token = 'client', target = id) =>
    call('POST', `/v1/applications/${target}/reject`, { token, key, body }, env);
  expect((await reject({}, 'other', 'other')).status).toBe(404);
  expect((await reject({}, 'bad', 'client', 'bad-id')).status).toBe(404);
  expect((await reject({}, 'unverified', 'unverified')).status).toBe(403);
  expect((await reject({})).body.error.details.field).toBe('idempotency_key');
  for (const body of [[], null, 'text', { status: 'rejected' }]) {
    expect((await reject(body, 'input')).body.error.code).toBe('validation_failed');
  }
  for (const status of ['hired', 'withdrawn'] as const) {
    env.jobs.applications.find((row) => row.id === id)!.status = status;
    const result = await reject({}, status);
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('application_not_pending');
  }
});

test('NFR-08 and FR-08 list only the worker’s applications with area-level job information', async () => {
  const { env, job, apply, seedOffering } = await applicationFixture();
  seedOffering();
  const pending = await apply({ note: 'I can help' });
  const { id, created_at } = pending.body.application as { id: string; created_at: string };
  const older = '44444444-4444-4444-8444-444444444444';
  const earlierJob = await env.jobs.create('c2', {
    ...valid,
    status: 'open',
    title: 'Stack chairs',
  });
  env.jobs.applications.push(
    {
      id: older,
      worker_id: 'w1',
      job_id: earlierJob.id,
      status: 'rejected',
      created_at: '2026-01-01T00:00:00.000Z',
    },
    { id: REVIEW, worker_id: 'b1', job_id: job.id, status: 'withdrawn', created_at },
  );
  const mine = () => call('GET', '/v1/applications/mine', { token: 'worker' }, env);
  const applicants = () => call('GET', `/v1/jobs/${job.id}/applicants`, { token: 'client' }, env);
  const summary = ({ id, title, starts_at, area }: typeof earlierJob) => ({
    id,
    title,
    starts_at,
    area,
  });

  const list = await mine();
  expect(list.status).toBe(200);
  expect(list.body).toEqual({
    applications: [
      { id, status: 'pending', created_at, note: 'I can help', job: summary(job) },
      {
        id: older,
        status: 'rejected',
        created_at: '2026-01-01T00:00:00.000Z',
        note: null,
        job: summary(earlierJob),
      },
    ],
  });
  expect((await applicants()).body.applicants).toMatchObject([{ application_id: id }]);
  expect((await call('GET', '/v1/applications/mine', { token: 'client' }, env)).status).toBe(403);
  expect((await call('GET', '/v1/applications/mine', {}, env)).status).toBe(401);

  const thread = `/v1/threads/${id}/messages`;
  const send = (key: string) =>
    call('POST', thread, { token: 'worker', body: { body: 'See you there' }, key }, env);
  expect((await send('before-withdrawal')).status).toBe(201);

  const withdraw = (key: string) =>
    call('POST', `/v1/applications/${id}/withdraw`, { token: 'worker', key }, env);
  const saved = await withdraw('withdraw');
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({
    application: { id, job_id: job.id, created_at, note: 'I can help', status: 'withdrawn' },
  });
  const replay = await withdraw('withdraw');
  expect(replay.status).toBe(200);
  expect(replay.body).toEqual(saved.body);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect((await withdraw('new-key')).body.error.code).toBe('not_pending');
  expect((await mine()).body.applications).toMatchObject([
    { id, status: 'withdrawn' },
    { id: older },
  ]);
  expect((await applicants()).body.applicants).toEqual([]);
  expect((await apply({}, 'apply-again')).body.error.code).toBe('already_applied');
  expect((await call('GET', thread, { token: 'worker' }, env)).body).toMatchObject({
    writable: false,
    messages: [{ body: 'See you there' }],
  });
  expect(await send('after-withdrawal')).toMatchObject({
    status: 409,
    body: { error: { code: 'thread_closed' } },
  });
});

test('FR-08 requires a withdrawal key and protects malformed, foreign and non-pending applications', async () => {
  const { env, id } = await shortlistFixture();
  const withdraw = (target: string, token: string, key?: string) =>
    call('POST', `/v1/applications/${target}/withdraw`, { token, key }, env);
  expect(await withdraw(id, 'worker')).toMatchObject({
    status: 422,
    body: { error: { code: 'validation_failed', details: { field: 'idempotency_key' } } },
  });
  for (const result of [
    await withdraw('bad-id', 'worker', 'bad'),
    await withdraw(id, 'both', 'foreign'),
  ]) {
    expect(result).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
  }
  expect((await withdraw(id, 'unverifiedWorker', 'unverified')).status).toBe(403);
  const application = env.jobs.applications.find((row) => row.id === id)!;
  env.jobs.bookings.push({
    job_id: application.job_id,
    application_id: id,
    status: 'awaiting_payment',
  });
  expect(await withdraw(id, 'worker', 'unpaid')).toMatchObject({
    status: 409,
    body: { error: { code: 'booking_pending' } },
  });
  expect(application.status).toBe('pending');
  env.jobs.bookings.pop();
  for (const [status, code] of [
    ['hired', 'already_hired'],
    ['rejected', 'not_pending'],
  ] as const) {
    application.status = status;
    expect(await withdraw(id, 'worker', status)).toMatchObject({
      status: 409,
      body: { error: { code } },
    });
    expect(application.status).toBe(status);
  }
});

test('FR-08 caps the worker history at the newest 100 applications', async () => {
  const env = setup();
  const ids = [];
  for (let index = 0; index <= MY_APPLICATIONS_LIMIT; index++) {
    const job = await env.jobs.create('c1', { ...valid, status: 'open' });
    const id = randomUUID();
    ids.push(id);
    env.jobs.applications.push({
      id,
      job_id: job.id,
      worker_id: 'w1',
      status: 'pending',
      created_at: new Date(NOW + index).toISOString(),
    });
  }
  const { body } = await call('GET', '/v1/applications/mine', { token: 'worker' }, env);
  expect((body.applications as { id: string }[]).map(({ id }) => id)).toEqual(
    ids.slice(1).reverse(),
  );
});

test('FR-08 includes the funded booking ID on a hired row', async () => {
  const { env, id } = await shortlistFixture();
  const application = env.jobs.applications.find((row) => row.id === id)!;
  application.status = 'hired';
  const bookingId = randomUUID();
  env.jobs.bookings.push({
    id: bookingId,
    job_id: application.job_id,
    application_id: id,
    status: 'funded',
    funded_at: new Date(NOW).toISOString(),
  });
  const { body } = await call('GET', '/v1/applications/mine', { token: 'worker' }, env);
  expect(body.applications).toMatchObject([{ id, status: 'hired', booking_id: bookingId }]);
});

async function applicantFixture(ai?: AiAdapter) {
  const { env, body } = await post(valid, 'client', setup(undefined, ai));
  const seeds = [
    ['w1', { ...offeringPreview, jobs_completed: 12, rating_avg: 3.5 }, { distanceKm: 18, cancellations: 2 }],
    ['w2', { ...offeringPreview, jobs_completed: 0, rating_avg: null }, { distanceKm: 20 }],
  ] as const;
  for (const [worker, offering, facts] of seeds) {
    env.jobs.seedOffering(worker, OPEN, offering, true, facts);
    await env.jobs.apply(worker, body.id!, 'Private note text');
  }
  const read = async () => {
    const result = await call('GET', `/v1/jobs/${body.id}/applicants`, { token: 'client' }, env);
    return result.body.applicants as { worker: { id: string }; reason: unknown }[];
  };
  return { env, read };
}

test('FR-26 applicants get rules reasons when no AI adapter is configured', async () => {
  const cards = await (await applicantFixture()).read();
  expect(cards.map(({ reason }) => reason)).toEqual([
    { source: 'rules', code: 'experienced', params: { count: 12 } },
    { source: 'rules', code: 'new_worker', params: {} },
  ]);
});

test('FR-26 applicant AI reasons never reorder and the AI sees no personal data', async () => {
  const fake = new FakeAiAdapter();
  const rules = await (await applicantFixture()).read();
  const { read } = await applicantFixture(fake);
  const cards = await read();
  expect(cards.map(({ worker }) => worker.id)).toEqual(rules.map(({ worker }) => worker.id));
  expect(cards.map(({ reason }) => reason)).toEqual(Array(2).fill({ source: 'ai', text: 'Steady Event setup worker' }));
  expect(fake.applicantCalls).toHaveLength(1);
  for (const facts of fake.applicantCalls[0]!.applicants)
    expect(Object.keys(facts).sort())
      .toEqual(['cancellations', 'category', 'distance_m', 'id', 'jobs_completed', 'rating']);
  const sent = JSON.stringify(fake.applicantCalls);
  for (const secret of ['Sam', 'Private note text', 'w1', 'w2', 'photo', 'phone']) expect(sent).not.toContain(secret);
  expect(fake.applicantCalls[0]!.applicants[0]).toMatchObject({ distance_m: 18000, rating: 3.5, jobs_completed: 12, cancellations: 2 });
});

test('FR-26 applicant reasons fall back to rules when the AI fails, is slow or returns junk', async () => {
  const base = { ...noApplicants, jobReasons: async () => ({}) };
  const rules = (await (await applicantFixture()).read()).map(({ reason }) => reason);
  const junkFor = (texts: unknown[]) => ({ ...base, applicantReasons: async ({ applicants }: Parameters<AiAdapter['applicantReasons']>[0]) =>
    Object.fromEntries(applicants.map(({ id }, index) => [id, texts[index] as string])) });
  for (const ai of [
    { ...base, applicantReasons: async () => { throw new Error('provider down'); } },
    { ...base, applicantReasons: () => new Promise<Record<string, string>>(() => {}) },
    junkFor(['two\nlines', 'x'.repeat(AI_REASON_MAX_CHARS + 1)]),
    junkFor([42, '   ']),
  ]) expect((await (await applicantFixture(ai)).read()).map(({ reason }) => reason)).toEqual(rules);
  const mixed = await (await applicantFixture(junkFor(['  Close by  ']))).read();
  expect(mixed.map(({ reason }) => reason)).toEqual([{ source: 'ai', text: 'Close by' }, rules[1]]);
}, 15_000);

test('recommendations and applicants share a per-user AI budget and keep returning rules reasons', async () => {
  const fake = new FakeAiAdapter();
  const env = await reasonFixture(fake);
  env.jobs.seedOffering('b1', OPEN, offering);
  const ownJob = await env.jobs.create('b1', { ...valid, status: 'open' });
  await env.jobs.apply('w1', ownJob.id, 'I can help.');
  const recommend = (token = 'both') => call('GET', recommendations, { token }, env);
  const applicants = () => call('GET', `/v1/jobs/${ownJob.id}/applicants`, { token: 'both' }, env);

  expect((await applicants()).body.applicants).toMatchObject([{ reason: { source: 'ai' } }]);
  for (let attempt = 1; attempt < AI_REASONS_LIMIT; attempt++) {
    const response = await recommend();
    expect(response.status).toBe(200);
    expect(response.body.jobs).toMatchObject(Array(3).fill({ reason: { source: 'ai' } }));
  }

  const jobFallback = await recommend();
  expect(jobFallback.status).toBe(200);
  expect(jobFallback.body.jobs).toMatchObject(Array(3).fill({ reason: rulesReason }));
  const applicantFallback = await applicants();
  expect(applicantFallback.status).toBe(200);
  expect(applicantFallback.body.applicants).toMatchObject([{ reason: { source: 'rules', code: 'new_worker', params: {} } }]);
  expect(fake.calls).toHaveLength(AI_REASONS_LIMIT - 1);
  expect(fake.applicantCalls).toHaveLength(1);
  expect((await recommend('worker')).body.jobs).toEqual(expect.arrayContaining([
    expect.objectContaining({ reason: expect.objectContaining({ source: 'ai' }) }),
  ]));
});

async function draftFixture(ai?: AiAdapter, now?: () => number) {
  const env = setup(undefined, ai, now);
  const { body } = await post(valid, 'client', env);
  env.jobs.seedOffering('w1', OPEN, offeringPreview);
  const draft = (token = 'worker', id = body.id!) => call('POST', `/v1/jobs/${id}/draft-note`, { token }, env);
  const untouched = () => ({
    applications: env.jobs.applications.length, bookings: env.jobs.bookings.length,
  });
  return { env, id: body.id!, draft, untouched };
}

test('FR-25 drafts a template note when no AI adapter is configured, and writes nothing', async () => {
  const { env, draft, untouched } = await draftFixture();
  const result = await draft();
  expect(result.status).toBe(200);
  expect(result.body).toEqual({
    note: "I'd like to help with Set out tables. I have completed 3 Event setup jobs on Jeeker.", source: 'template',
  });
  expect(untouched()).toEqual({ applications: 0, bookings: 0 });
  expect((await call('GET', '/v1/applications/mine', { token: 'worker' }, env)).body).toEqual({ applications: [] });
});

test('FR-25 the template has a variant for a worker with no finished jobs', async () => {
  const { env, draft } = await draftFixture();
  env.offerings.offerings[0]!.jobs_completed = 0;
  expect((await draft()).body.note).toBe("I'd like to help with Set out tables. I am new to Event setup jobs on Jeeker and will do my best.");
  env.offerings.offerings[0]!.jobs_completed = 1;
  expect((await draft()).body.note).toBe("I'd like to help with Set out tables. I have completed 1 Event setup job on Jeeker.");
});

test('FR-25 an AI note is trimmed, marked ai and built from facts that hold no personal data', async () => {
  const fake = new FakeAiAdapter();
  const { env, draft, untouched } = await draftFixture(fake);
  const result = await draft();
  expect(result.body).toEqual({ note: 'I would be glad to help with Set out tables.', source: 'ai' });
  expect(fake.draftCalls).toEqual([{ category: 'Event setup', title: 'Set out tables', jobs_completed: 3, rating: 4.75 }]);
  const sent = JSON.stringify(fake.draftCalls);
  for (const secret of ['Sam', 'w1', 'c1', 'photo', 'phone', 'Fictional Road', 'Twenty tables']) expect(sent).not.toContain(secret);
  expect(untouched()).toEqual({ applications: 0, bookings: 0 });
  expect(env.jobs.applications).toHaveLength(0);
});

test('FR-25 limits eligible drafts per user and resets at the end of the fixed window', async () => {
  let time = NOW;
  const fake = new FakeAiAdapter();
  const { env, draft } = await draftFixture(fake, () => time);
  for (let attempt = 0; attempt < AI_DRAFT_LIMIT; attempt++) {
    expect((await draft('worker', OPEN)).status).toBe(404);
    expect((await draft('both')).body.error.code).toBe('offering_missing');
    const response = await draft();
    expect(response.status).toBe(200);
    expect(response.body.source).toBe('ai');
  }
  const limit = await draft();
  expect(limit.status).toBe(429);
  expect(limit.body.error.code).toBe('rate_limited');
  expect(limit.headers.get('Retry-After')).toBe(String(AI_LIMIT_WINDOW_MS / 1000));
  expect(fake.draftCalls).toHaveLength(AI_DRAFT_LIMIT);

  env.jobs.seedOffering('b1', OPEN, offeringPreview);
  expect((await draft('both')).status).toBe(200);
  time += AI_LIMIT_WINDOW_MS - 1;
  expect((await draft()).headers.get('Retry-After')).toBe('1');
  expect(fake.draftCalls).toHaveLength(AI_DRAFT_LIMIT + 1);
  time++;
  expect((await draft()).status).toBe(200);
  expect(fake.draftCalls).toHaveLength(AI_DRAFT_LIMIT + 2);
});

test('FR-25 falls back to the template when the AI fails, is slow or returns junk', async () => {
  const template = (await (await draftFixture()).draft()).body;
  expect(template.source).toBe('template');
  const withNote = (draftNote: () => Promise<string>): AiAdapter => ({ ...noApplicants, jobReasons: async () => ({}), draftNote });
  for (const draftNote of [
    async () => { throw new Error('provider down'); },
    () => new Promise<string>(() => {}),
    async () => '   ',
    async () => 42 as unknown as string,
    async () => 'x'.repeat(MAX_APPLICATION_NOTE_LENGTH + 1),
  ]) expect((await (await draftFixture(withNote(draftNote))).draft()).body).toEqual(template);
  const edge = await (await draftFixture(withNote(async () => `  ${'x'.repeat(MAX_APPLICATION_NOTE_LENGTH)}  `))).draft();
  expect(edge.body).toEqual({ note: 'x'.repeat(MAX_APPLICATION_NOTE_LENGTH), source: 'ai' });
}, 15_000);

test('FR-25 denies signed-out callers, clients and unverified workers before looking up a job', async () => {
  const { env, draft, id } = await draftFixture();
  const lookup = vi.spyOn(env.jobs.jobs, 'find');
  expect((await call('POST', `/v1/jobs/${id}/draft-note`, {}, env)).status).toBe(401);
  for (const token of ['client', 'unverifiedWorker']) {
    const result = await draft(token, 'bad-id');
    expect(result.status).toBe(403);
    expect(result.body.error).toMatchObject({
      code: token === 'client' ? 'permission_denied' : 'id_not_verified',
      details: { permission: 'applications.create', level_required: 2 },
    });
  }
  expect(lookup).not.toHaveBeenCalled();
  expect((await call('GET', `/v1/jobs/${id}/draft-note`, { token: 'worker' }, env)).status).toBe(405);
});

test.each([
  ['an unknown job', 'unknown', 404, 'not_found'],
  ['a malformed id', 'bad-id', 404, 'not_found'],
])('FR-25 returns 404 for %s', async (_, id, status, code) => {
  const { draft } = await draftFixture();
  const result = await draft('worker', id === 'unknown' ? randomUUID() : id);
  expect([result.status, result.body.error.code]).toEqual([status, code]);
});

test('FR-25 refuses the same cases as applying: closed, own job, no offering, already applied', async () => {
  const { env, id, draft } = await draftFixture();
  expect((await draft('both')).body.error.code).toBe('offering_missing');
  expect((await call('POST', `/v1/jobs/${id}/draft-note`, { token: 'client' }, env)).status).toBe(403);
  env.jobs.applications.push({ job_id: id, worker_id: 'w1', status: 'pending' });
  expect((await draft()).body.error.code).toBe('already_applied');
  env.jobs.applications.length = 0;
  env.jobs.jobs[0]!.status = 'cancelled';
  const closed = await draft();
  expect([closed.status, closed.body.error.code]).toEqual([409, 'job_not_open']);
});

const refused = (field: string) => ({
  code: 'validation_failed', message: 'Check the details and try again.', details: { field, reason: 'address_in_text' },
});

test.each([
  ['title', { title: 'Paint at 1 Fictional Road' }],
  ['description', { description: 'Meet at 1 Fictional Rd.' }],
  ['area', { area: '1 Fictional Road' }],
])('refuses a post with the address in the %s, saves nothing and leaves the key free', async (field, change) => {
  const env = setup();
  const result = await post({ ...valid, ...change }, 'client', env, 'address');
  expect(result.status).toBe(422);
  expect(result.body.error).toEqual(refused(field));
  expect(JSON.stringify(result.body)).not.toContain('Fictional');
  expect(env.jobs.jobs).toHaveLength(0);
  expect((await post(valid, 'client', env, 'address')).status).toBe(201);
});

test.each([
  ['the title', { title: 'Paint at 1 Fictional Road' }],
  ['the address alone', { address: '14 Side Road' }],
])('refuses a patch of %s that makes the saved title repeat the address and leaves the key free', async (_what, change) => {
  const env = setup();
  const { body } = await post({ ...valid, title: 'Meet at 14 Side Road' }, 'client', env);
  const path = `/v1/jobs/${body.id}`;
  const before = { ...env.jobs.jobs[0] };
  const edit = (body: object) => call('PATCH', path, { token: 'client', body, key: 'edit' }, env);
  for (const body of [change, { ...change, price_cents: 30000 }]) {
    const result = await edit(body);
    expect(result.status).toBe(422);
    expect(result.body.error).toEqual(refused('title'));
    expect(env.jobs.jobs[0]).toEqual(before);
  }
  const corrected = { ...change, title: 'Paint a wall', price_cents: 30000 };
  expect((await edit(corrected)).status).toBe(200);
  expect(env.jobs.jobs[0]).toMatchObject(corrected);
});

test('a job that already repeats its address refuses a new price and can still be cancelled', async () => {
  const env = setup();
  const saved = await env.jobs.create('c1', { ...valid, title: 'Paint at 1 Fictional Road', currency: 'ZAR', status: 'open' });
  const path = `/v1/jobs/${saved.id}`;
  const result = await call('PATCH', path, { token: 'client', body: { price_cents: 30000 } }, env);
  expect(result.body.error).toEqual(refused('title'));
  expect(env.jobs.jobs[0]?.price_cents).toBe(valid.price_cents);
  expect((await call('POST', `${path}/cancel`, { token: 'client' }, env)).status).toBe(200);
});

test('an edit that puts the address into the title of a cancelled job is still job_not_open', async () => {
  const env = setup();
  const { body } = await post(valid, 'client', env);
  env.jobs.jobs[0]!.status = 'cancelled';
  const result = await call('PATCH', `/v1/jobs/${body.id}`, { token: 'client', body: { title: 'Paint at 1 Fictional Road' } }, env);
  expect([result.status, result.body.error.code]).toEqual([409, 'job_not_open']);
});

test('no answer to a worker or a visitor holds the address of a posted job', async () => {
  const env = setup();
  open.push(env);
  env.jobs.seedOffering('w1', OPEN, offeringPreview, true, {}, valid.location);
  const { body } = await post({ ...valid, address: '77 Hidden Road, Gardens' }, 'client', env);
  const id = body.id!;
  const seen = async (path: string) => {
    const result = await call('GET', path, { token: 'worker' }, env);
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.body)).toContain(id);
    expect(JSON.stringify(result.body)).not.toContain('Hidden');
  };
  await seen(`/v1/jobs/open?${point}`);
  await seen(`/v1/jobs/open?${point}&view=card`);
  await seen(`/v1/jobs/open/${id}?${point}`);
  await seen(recommendations);
  expect((await call('POST', `/v1/jobs/${id}/applications`, { token: 'worker', body: {}, key: 'apply' }, env)).status).toBe(201);
  await seen('/v1/applications/mine');
  expect((await call('GET', `/v1/jobs/open/${id}?${point}`, {}, env)).status).toBe(401);
  expect((await call('GET', `/v1/jobs/${id}`, { token: 'client' }, env)).body.address).toBe('77 Hidden Road, Gardens');
});
