import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { JobReviewDetailResponse } from '@jeeker/shared';
import { afterEach, expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminJobRepository } from './job-review.repository.fake';

const client = '10000000-0000-4000-8000-000000000001';
const reviewer = '10000000-0000-4000-8000-000000000002';
const support = '10000000-0000-4000-8000-000000000003';
const worker = '10000000-0000-4000-8000-000000000004';
const suspended = '10000000-0000-4000-8000-000000000005';
const superAdmin = '10000000-0000-4000-8000-000000000006';
const otherWorker = '10000000-0000-4000-8000-000000000007';
const otherReviewer = '10000000-0000-4000-8000-000000000008';
const category = '20000000-0000-4000-8000-000000000001';
const queue = '/v1/admin/jobs/in-review';
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture() {
  const actors = [client, reviewer, support, worker, suspended, superAdmin, otherWorker, otherReviewer];
  const accounts: UserAccount[] = actors.map((id) => ({
    id, types: id === client ? ['client'] : id === worker || id === otherWorker ? ['worker'] : [],
    adminLevel: id === reviewer || id === otherReviewer || id === suspended ? 'moderator' :
      id === support ? 'support' : id === superAdmin ? 'super_admin' : null,
    idVerified: id === worker || id === otherWorker, hasPayoutAccount: false, suspended: id === suspended, detailsComplete: true,
    firstName: id === client ? 'Ari' : 'Sam', emailVerified: true, phone: `test:${id}`,
  }));
  const users = new InMemoryUserRepository(accounts);
  const notifications = new InMemoryNotificationRepository();
  const jobs = new InMemoryJobRepository([{ id: category, name: 'Gardening', needs_review: true }], undefined, users);
  const base = {
    category_id: category, title: 'Mow the lawn', description: 'Front lawn.', starts_at: '2099-01-01T08:00:00.000Z',
    location: { lat: -33.9, lng: 18.4 }, address: '1 Private Road', area: 'Sea Point', price_cents: 25000,
    currency: 'ZAR' as const, workers_needed: 1,
  };
  const held = await jobs.create(client, { ...base, status: 'in_review' });
  const open = await jobs.create(client, { ...base, title: 'Already open', status: 'open' });
  for (const actor of [worker, otherWorker]) {
    jobs.seedOffering(actor, category, { rate_cents: null, currency: 'ZAR', jobs_completed: 0, rating_avg: null });
  }
  // The reviewer’s own held post, which they may never decide.
  const own = await jobs.create(reviewer, { ...base, title: 'Reviewer post', status: 'in_review' });
  const review = new InMemoryAdminJobRepository(jobs, users, notifications);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users, jobs, adminJobs: review, notifications,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = (url: string, actor = reviewer) => fetch(origin + url, { headers: { Authorization: `Bearer ${actor}` } });
  function decide(input: unknown, key: string | null = 'decision', actor = reviewer, job = held.id) {
    return fetch(`${origin}/v1/admin/jobs/${job}/decision`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(input),
    });
  }
  return { held, own, open, get, decide, jobs, review, notifications, origin };
}

test('lists held jobs oldest first without the address or the reviewer’s own posts', async () => {
  const { held, get } = await fixture();
  const response = await get(queue);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body = await response.json();
  expect(body).toEqual({ jobs: [{
    id: held.id, title: 'Mow the lawn', description: 'Front lawn.', categoryName: 'Gardening',
    startsAt: '2099-01-01T08:00:00.000Z', priceCents: 25000, currency: 'ZAR', area: 'Sea Point',
    clientFirstName: 'Ari', createdAt: held.created_at,
  }] });
  expect(JSON.stringify(body)).not.toContain('Private Road');
  expect((await get(queue, superAdmin)).status).toBe(200);
});

test.each([client, support, suspended, worker])('refuses queue and decision access for %s', async (actor) => {
  const { get, decide, open } = await fixture();
  expect((await get(queue, actor)).status).toBe(403);
  expect((await get(`/v1/admin/jobs/${open.id}`, actor)).status).toBe(403);
  expect((await decide({ decision: 'release' }, 'key', actor)).status).toBe(403);
});

test('releasing opens the job for workers, audits, notifies the client and survives retries', async () => {
  const { held, get, decide, jobs, review, notifications } = await fixture();
  const results = await Promise.all([decide({ decision: 'release' }), decide({ decision: 'release' })]);
  for (const response of results) {
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ job: { id: held.id, status: 'open' } });
  }
  expect(results.filter((response) => response.headers.has('idempotency-replayed'))).toHaveLength(1);
  // The same decider repeating the same outcome on a new key is a retry, not a conflict.
  expect((await decide({ decision: 'release' }, 'another')).status).toBe(200);
  expect((await decide({ decision: 'remove', reason: 'Late' }, 'third')).status).toBe(409);
  expect((await decide({ decision: 'release' }, 'fourth', superAdmin)).status).toBe(409);
  expect(review.audit).toMatchObject([{ actorId: reviewer, action: 'job.release', targetType: 'job', targetId: held.id, details: {} }]);
  expect(notifications.rows).toMatchObject([{ user_id: client, kind: 'job_released', path: `/jobs/${held.id}`, params: { job_title: 'Mow the lawn' } }]);
  const open = await jobs.listOpen(worker, { q: '', cursor: null, limit: 10, now: Date.parse('2098-01-01T00:00:00Z'), lat: -33.9, lng: 18.4 });
  expect(open.map(({ id }) => id)).toContain(held.id);
  await expect((await get(queue)).json()).resolves.toEqual({ jobs: [] });
});

test('removing needs a reason, cancels the job and tells the client', async () => {
  const { held, decide, jobs, review, notifications } = await fixture();
  expect((await decide({ decision: 'release' }, null)).status).toBe(422);
  for (const reason of [undefined, ' ', 'x'.repeat(501)]) {
    expect((await decide({ decision: 'remove', reason })).status).toBe(422);
  }
  expect((await decide({ decision: 'release', reason: 'Fine' })).status).toBe(422);
  expect((await decide({ decision: 'other' })).status).toBe(422);
  const response = await decide({ decision: 'remove', reason: '  Not allowed  ' });
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ job: { id: held.id, status: 'cancelled' } });
  expect((await decide({ decision: 'remove', reason: 'Not allowed' }, 'again')).status).toBe(200);
  expect(jobs.jobs.find(({ id }) => id === held.id)!.status).toBe('cancelled');
  expect(review.audit).toMatchObject([{ actorId: reviewer, action: 'job.remove', targetType: 'job', targetId: held.id, details: { reason: 'Not allowed' } }]);
  expect(notifications.rows).toMatchObject([{ user_id: client, kind: 'job_removed', path: `/jobs/${held.id}` }]);
  const open = await jobs.listOpen(worker, { q: '', cursor: null, limit: 10, now: Date.parse('2098-01-01T00:00:00Z'), lat: -33.9, lng: 18.4 });
  expect(open.map(({ id }) => id)).not.toContain(held.id);
});

test('refuses a decision on the reviewer’s own job and returns 404 for unknown jobs', async () => {
  const { own, decide, review, jobs } = await fixture();
  expect((await decide({ decision: 'release' }, 'self', reviewer, own.id)).status).toBe(403);
  expect((await decide({ decision: 'release' }, 'missing', reviewer, '10000000-0000-4000-8000-000000000099')).status).toBe(404);
  expect((await decide({ decision: 'release' }, 'bad', reviewer, 'not-an-id')).status).toBe(404);
  // Even if the route check were bypassed, the repository refuses.
  await expect(review.decide(reviewer, own.id, { decision: 'release' })).resolves.toBe('forbidden');
  expect(jobs.jobs.find(({ id }) => id === own.id)!.status).toBe('in_review');
  expect(review.audit).toEqual([]);
});

test('a job that is not held is already decided', async () => {
  const { jobs, decide } = await fixture();
  const open = jobs.jobs.find(({ title }) => title === 'Already open')!;
  expect((await decide({ decision: 'release' }, 'open', reviewer, open.id)).status).toBe(409);
});

test('shows one open job to authorized staff without its private address', async () => {
  const { open, own, get } = await fixture();
  for (const actor of [reviewer, superAdmin]) {
    const response = await get(`/v1/admin/jobs/${open.id}`, actor);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json() as JobReviewDetailResponse;
    expect(body).toMatchObject({ job: { id: open.id, status: 'open', hasLiveBooking: false } });
    expect(body.job).not.toHaveProperty('address');
    expect(JSON.stringify(body)).not.toContain('Private Road');
  }
  expect((await get(`/v1/admin/jobs/${own.id}`)).status).toBe(403);
  expect((await get('/v1/admin/jobs/10000000-0000-4000-8000-000000000099')).status).toBe(404);
  expect((await get('/v1/admin/jobs/not-an-id')).status).toBe(404);
});

test('only the documented methods are served', async () => {
  const { get, held, origin } = await fixture();
  const path = `/v1/admin/jobs/${held.id}`;
  const decision = await get(`${path}/decision`);
  expect(decision.status).toBe(405);
  expect(decision.headers.get('allow')).toBe('POST');
  const detail = await fetch(origin + path, { method: 'POST', headers: { Authorization: `Bearer ${reviewer}` } });
  expect(detail.status).toBe(405);
  expect(detail.headers.get('allow')).toBe('GET');
});

test('removing an open job closes pending applications and records the removal once', async () => {
  const { open, get, decide, jobs, review, notifications, origin } = await fixture();
  await expect(jobs.apply(worker, open.id, null)).resolves.toMatchObject({ status: 'pending' });
  jobs.applications[0]!.shortlisted = true;
  jobs.bookings.push({ job_id: open.id, status: 'cancelled' }, { job_id: open.id, status: 'refunded' });
  const input = { decision: 'remove', reason: '  Not allowed  ', expectedStatus: 'open' };
  const response = await decide(input, 'first', reviewer, open.id);
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ job: { id: open.id, status: 'cancelled' } });
  expect((await decide(input, 'retry', reviewer, open.id)).status).toBe(200);
  expect((await decide({ decision: 'remove', reason: 'Not allowed' }, 'legacy', reviewer, open.id)).status).toBe(200);
  const other = await decide(input, 'other', otherReviewer, open.id);
  expect(other.status).toBe(409);
  await expect(other.json()).resolves.toMatchObject({ error: { code: 'job_not_open' } });
  expect(review.audit).toMatchObject([{ actorId: reviewer, action: 'job.remove', targetId: open.id, details: { reason: 'Not allowed' } }]);
  expect(notifications.rows).toMatchObject([{ user_id: client, kind: 'job_removed', path: `/jobs/${open.id}` }]);
  const visible = await jobs.listOpen(worker, { q: '', cursor: null, limit: 10, now: Date.now(), ...open.location });
  expect(visible.map(({ id }) => id)).not.toContain(open.id);
  const apply = await fetch(`${origin}/v1/jobs/${open.id}/applications`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${otherWorker}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'apply' },
    body: '{}',
  });
  expect(apply.status).toBe(409);
  await expect(apply.json()).resolves.toMatchObject({ error: { code: 'job_not_open' } });
  expect(jobs.applications).toMatchObject([{ job_id: open.id, status: 'closed', shortlisted: false }]);
  await expect((await get(`/v1/admin/jobs/${open.id}`)).json()).resolves.toMatchObject({
    job: { status: 'cancelled', hasLiveBooking: false },
  });
});

test('removal checks the expected status and refuses a live booking without side effects', async () => {
  const { held, open, get, decide, jobs, review, notifications } = await fixture();
  const input = { decision: 'remove', reason: 'Not allowed', expectedStatus: 'open' };
  const heldResponse = await decide(input);
  expect(heldResponse.status).toBe(409);
  await expect(heldResponse.json()).resolves.toMatchObject({ error: { code: 'job_not_open' } });
  const legacy = await decide({ decision: 'remove', reason: 'Not allowed' }, 'legacy', reviewer, open.id);
  expect(legacy.status).toBe(409);
  await expect(legacy.json()).resolves.toMatchObject({ error: { code: 'already_decided' } });
  jobs.bookings.push({ job_id: open.id, status: 'awaiting_payment' });
  const path = `/v1/admin/jobs/${open.id}`;
  await expect((await get(path)).json()).resolves.toMatchObject({ job: { status: 'open', hasLiveBooking: true } });
  const booked = await decide(input, 'booked', reviewer, open.id);
  expect(booked.status).toBe(409);
  await expect(booked.json()).resolves.toMatchObject({
    error: { code: 'job_not_open', message: 'This job is not open, or it has a live booking.' },
  });
  expect(jobs.jobs.find(({ id }) => id === open.id)?.status).toBe('open');
  expect(jobs.jobs.find(({ id }) => id === held.id)?.status).toBe('in_review');
  expect(review.audit).toEqual([]);
  expect(notifications.rows).toEqual([]);
});

test.each([
  { decision: 'release', expectedStatus: 'open' },
  { decision: 'remove', reason: 'Not allowed', expectedStatus: 'in_review' },
  { decision: 'remove', reason: 'Not allowed', expectedStatus: null },
])('validates expectedStatus on decisions: %j', async (input) => {
  const { decide } = await fixture();
  const response = await decide(input);
  expect(response.status).toBe(422);
  await expect(response.json()).resolves.toMatchObject({ error: { code: 'validation_failed', details: { field: 'expectedStatus' } } });
});

test('releasing a job whose start time has passed is refused, but it can still be removed', async () => {
  const { held, jobs, decide, review } = await fixture();
  jobs.jobs.find(({ id }) => id === held.id)!.starts_at = '2020-01-01T08:00:00.000Z';
  const response = await decide({ decision: 'release' });
  expect(response.status).toBe(409);
  await expect(response.json()).resolves.toMatchObject({ error: { code: 'job_expired' } });
  expect(jobs.jobs.find(({ id }) => id === held.id)!.status).toBe('in_review');
  expect(review.audit).toEqual([]);
  expect((await decide({ decision: 'remove', reason: 'Too late' }, 'remove')).status).toBe(200);
});

test('a second staff member retrying with the same key after the first decided gets a conflict', async () => {
  const { decide } = await fixture();
  expect((await decide({ decision: 'release' }, 'shared-key')).status).toBe(200);
  expect((await decide({ decision: 'release' }, 'shared-key', superAdmin)).status).toBe(409);
});
