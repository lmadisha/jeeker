import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryReportRepository } from '../reports/report.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminReportRepository } from './report-review.repository.fake';

const ids = {
  client: '10000000-0000-4000-8000-000000000001',
  worker: '10000000-0000-4000-8000-000000000002',
  moderator: '10000000-0000-4000-8000-000000000003',
  support: '10000000-0000-4000-8000-000000000004',
  superAdmin: '10000000-0000-4000-8000-000000000005',
  suspended: '10000000-0000-4000-8000-000000000006',
  other: '10000000-0000-4000-8000-000000000007',
};
const category = '20000000-0000-4000-8000-000000000001';
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));
// Response bodies are checked field by field below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (response: Response) => response.json() as Promise<any>;

async function fixture() {
  const accounts: UserAccount[] = Object.values(ids).map((id) => ({
    id, types: id === ids.client ? ['client'] : id === ids.worker || id === ids.other ? ['worker'] : [],
    adminLevel: id === ids.moderator || id === ids.suspended ? 'moderator'
      : id === ids.support ? 'support' : id === ids.superAdmin ? 'super_admin' : null,
    idVerified: false, hasPayoutAccount: false, suspended: id === ids.suspended, detailsComplete: true,
    firstName: id === ids.client ? 'Ari' : id === ids.worker ? 'Wen' : id === ids.moderator ? 'Mo' : 'Xi',
  }));
  const users = new InMemoryUserRepository(accounts);
  const jobs = new InMemoryJobRepository([{ id: category, name: 'Gardening', needs_review: false }], undefined, users);
  const base = {
    category_id: category, title: 'Mow the lawn', description: 'Front lawn.', starts_at: '2099-01-01T08:00:00.000Z',
    location: { lat: -33.9, lng: 18.4 }, address: '1 Private Road', area: 'Sea Point', price_cents: 25000,
    currency: 'ZAR' as const, workers_needed: 1, status: 'open' as const,
  };
  const job = await jobs.create(ids.client, base);
  const modJob = await jobs.create(ids.moderator, { ...base, title: 'Staff post' });
  const reports = new InMemoryReportRepository(users, jobs);
  const file = async (reporter: string, targetType: 'user' | 'job', targetId: string) => {
    const result = await reports.create(reporter, { targetType, targetId, reason: 'harassment', details: 'Rude' });
    if (typeof result === 'string') throw new Error(result);
    return result.report.id;
  };
  const onWorker = await file(ids.client, 'user', ids.worker);
  const onWorkerToo = await file(ids.other, 'user', ids.worker);
  const onJob = await file(ids.worker, 'job', job.id);
  const byModerator = await file(ids.moderator, 'user', ids.worker);
  const aboutModerator = await file(ids.client, 'user', ids.moderator);
  const aboutModeratorJob = await file(ids.client, 'job', modJob.id);
  const review = new InMemoryAdminReportRepository(reports, users, jobs);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users, jobs, reports, adminReports: review,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = (actor = ids.moderator) => fetch(`${origin}/v1/admin/reports`, { headers: { Authorization: `Bearer ${actor}` } });
  const decide = (id: string, body: unknown, key: string | null = 'k', actor = ids.moderator, method = 'POST') =>
    fetch(`${origin}/v1/admin/reports/${id}/decision`, {
      method,
      headers: {
        Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: JSON.stringify(body),
    });
  return { get, decide, review, reports, ids: { onWorker, onWorkerToo, onJob, byModerator, aboutModerator, aboutModeratorJob }, job };
}

test('lists open reports oldest first without the moderator’s own, with target counts', async () => {
  const { get, job, ids: r } = await fixture();
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const { reports } = await json(response);
  expect(reports.map((item: { id: string }) => item.id)).toEqual([r.onWorker, r.onWorkerToo, r.onJob]);
  expect(reports[0]).toEqual({
    id: r.onWorker, reason: 'harassment', details: 'Rude', reporterFirstName: 'Ari',
    target: { type: 'user', id: ids.worker, firstName: 'Wen' }, openForTarget: 3, createdAt: expect.any(String),
  });
  expect(reports[2]).toMatchObject({
    reporterFirstName: 'Wen', target: { type: 'job', id: job.id, title: 'Mow the lawn' }, openForTarget: 1,
  });
});

test.each([[ids.support, 403], [ids.client, 403], [ids.suspended, 403]])('refuses %s the queue and decisions', async (actor, status) => {
  const { get, decide, ids: r } = await fixture();
  expect((await get(actor)).status).toBe(status);
  expect((await decide(r.onWorker, { decision: 'action' }, 'k', actor)).status).toBe(status);
});

test('a moderator actions a report, a retry replays it, and another decision conflicts', async () => {
  const { get, decide, review, ids: r } = await fixture();
  const done = await decide(r.onWorker, { decision: 'action', note: ' Warned. ' });
  expect(done.status).toBe(200);
  await expect(json(done)).resolves.toEqual({ report: { id: r.onWorker, status: 'actioned' } });
  expect((await decide(r.onWorker, { decision: 'action', note: ' Warned. ' })).headers.get('idempotency-replayed')).toBe('true');
  // Same decider and outcome on another instance (new key) succeeds and writes nothing more.
  expect((await decide(r.onWorker, { decision: 'action' }, 'other')).status).toBe(200);
  expect(review.audit.map(({ action, targetType, targetId, details, actorId }) => [action, targetType, targetId, details, actorId]))
    .toEqual([['report.action', 'report', r.onWorker, { reason: 'Warned.' }, ids.moderator]]);
  const conflict = await decide(r.onWorker, { decision: 'dismiss' }, 'third');
  expect(conflict.status).toBe(409);
  expect((await json(conflict)).error.code).toBe('already_decided');
  expect((await decide(r.onWorker, { decision: 'action' }, 'fourth', ids.superAdmin)).status).toBe(409);
  const queue = (await json(await get())).reports.map((item: { id: string }) => item.id);
  expect(queue).toEqual([r.onWorkerToo, r.onJob]);
});

test('a super admin can dismiss a report without a note', async () => {
  const { decide, review, ids: r } = await fixture();
  const response = await decide(r.onJob, { decision: 'dismiss' }, 'k', ids.superAdmin);
  await expect(json(response)).resolves.toEqual({ report: { id: r.onJob, status: 'dismissed' } });
  expect(review.audit[0]).toMatchObject({ action: 'report.dismiss', details: {} });
});

test('refuses reports the moderator filed or that involve them or their job', async () => {
  const { decide, review, ids: r } = await fixture();
  for (const id of [r.byModerator, r.aboutModerator, r.aboutModeratorJob]) {
    expect((await decide(id, { decision: 'dismiss' }, id)).status).toBe(403);
  }
  expect(review.audit).toEqual([]);
});

test('validates the id, the body, the key and the method', async () => {
  const { decide, ids: r } = await fixture();
  expect((await decide('not-a-uuid', { decision: 'action' })).status).toBe(404);
  expect((await decide('10000000-0000-4000-8000-0000000000ff', { decision: 'action' })).status).toBe(404);
  for (const body of [{}, { decision: 'ban' }, { decision: 'action', note: '' }, { decision: 'action', note: 5 },
    { decision: 'action', note: 'x'.repeat(501) }, { decision: 'action', extra: 1 }, []]) {
    expect((await decide(r.onWorker, body)).status).toBe(422);
  }
  expect((await decide(r.onWorker, { decision: 'action' }, null)).status).toBe(422);
  expect((await decide(r.onWorker, { decision: 'action' }, 'k', ids.moderator, 'PUT')).status).toBe(405);
  expect((await decide(r.onWorker, { decision: 'action', note: 'x'.repeat(500) }, 'ok')).status).toBe(200);
});
