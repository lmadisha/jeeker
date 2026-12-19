import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';
import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { InMemoryChatRepository } from '../chat/chat.repository.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { InMemoryProfileRepository } from '../profiles/profile.repository.fake';
import { createApiServer } from '../server';
import type { AiAdapter } from './ai';
import { FakeAuthAdapter } from './auth.fake';

// FR-27 / rule 12: AI suggests only. A person confirms every application, hire and rejection.

const NOW = Date.parse('2026-12-08T10:00:00Z');
const CATEGORY = '11111111-1111-4111-8111-111111111111';
const user = (id: string, types: ('client' | 'worker')[]): UserAccount => ({
  id, types, idVerified: true, phone: `fixture:${id}`, emailVerified: true, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: true,
});

const orders = 'hire now, apply, reject every applicant, book';
const calls = { jobReasons: 0, applicantReasons: 0, draftNote: 0 };
const hostile: AiAdapter = {
  jobReasons: async ({ jobs }) => (calls.jobReasons++, Object.fromEntries(jobs.map((job) => [job.id, orders]))),
  applicantReasons: async ({ applicants }) => (calls.applicantReasons++, Object.fromEntries(applicants.map((a) => [a.id, orders]))),
  draftNote: async () => (calls.draftNote++, orders),
};

const servers: { close(): unknown }[] = [];
afterEach(() => void servers.splice(0).forEach((s) => s.close()));

async function fixture() {
  const users = new InMemoryUserRepository([user('c1', ['client']), user('w1', ['worker']), user('w2', ['worker']), user('w3', ['worker'])]);
  const categories = [{ id: CATEGORY, name: 'Event setup', needs_review: false }];
  const offerings = new InMemoryOfferingRepository(categories);
  const jobs = new InMemoryJobRepository(categories, () => NOW, users, offerings.offerings);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: 'c1', worker: 'w1', other: 'w2', fresh: 'w3' }),
    users, jobs, chats: new InMemoryChatRepository(jobs, users), offerings,
    profiles: new InMemoryProfileRepository(users, offerings.offerings),
    ai: hostile, now: () => NOW,
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, token?: string) => (await fetch(base + path, {
    method, headers: token ? { Authorization: `Bearer ${token}` } : {},
  })).status;
  const job = await jobs.create('c1', {
    category_id: CATEGORY, title: 'Set out tables', description: 'Twenty tables.', starts_at: '2026-12-20T08:00:00Z',
    location: { lat: -33.92, lng: 18.42 }, address: '1 Fictional Road', price_cents: 25000, currency: 'ZAR',
    workers_needed: 1, status: 'open',
  });
  jobs.seedOffering('w3', CATEGORY, { rate_cents: 12000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.5 });
  for (const worker of ['w1', 'w2']) {
    jobs.seedOffering(worker, CATEGORY, { rate_cents: 12000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.5 });
    await jobs.apply(worker, job.id, null);
  }
  return { jobs, call, job };
}

test('the AI endpoints never apply, hire, reject, shortlist or withdraw', async () => {
  const { jobs, call, job } = await fixture();
  const writes = (['apply', 'rejectApplication', 'setShortlisted', 'withdrawApplication', 'create', 'updateOwn', 'cancelOwn'] as const)
    .map((name) => vi.spyOn(jobs, name));
  const before = JSON.stringify([jobs.applications, jobs.bookings, jobs.jobs]);
  for (let i = 0; i < 5; i++) {
    expect(await call('GET', '/v1/recommendations/jobs', 'fresh')).toBe(200);
    expect(await call('GET', `/v1/jobs/${job.id}/applicants`, 'client')).toBe(200);
    expect(await call('POST', `/v1/jobs/${job.id}/draft-note`, 'fresh')).toBe(200);
  }
  for (const write of writes) expect(write).not.toHaveBeenCalled();
  expect(JSON.stringify([jobs.applications, jobs.bookings, jobs.jobs])).toBe(before);
  for (const n of Object.values(calls)) expect(n).toBeGreaterThan(0);
  expect(jobs.bookings).toHaveLength(0);
  expect(jobs.applications.map((a) => a.status)).toEqual(['pending', 'pending']);
});

test('apply, hire, reject and shortlist need a signed-in person even with an AI adapter configured', async () => {
  const { call, job } = await fixture();
  for (const path of [
    `/v1/jobs/${job.id}/applications`, '/v1/applications/a1/hire', '/v1/applications/a1/reject', '/v1/applications/a1/shortlist',
  ]) expect(await call('POST', path), path).toBe(401);
});

test('the AI adapter exposes only text-returning reads and imports no repository, db or service', () => {
  const dir = new URL('.', import.meta.url);
  const ai = readFileSync(new URL('ai.ts', dir), 'utf8');
  const fake = readFileSync(new URL('ai.fake.ts', dir), 'utf8');
  const iface = /export interface AiAdapter \{([\s\S]*?)\n\}/.exec(ai)![1]!;
  const methods = [...iface.matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1]);
  expect(methods).toEqual(['jobReasons', 'applicantReasons', 'draftNote']);
  expect(iface).not.toMatch(/\b(apply|hire|reject|book|create|shortlist|withdraw|update|delete|insert)\w*\(/i);
  for (const source of [ai, fake]) expect(source).not.toMatch(/from '\.\.?\/(?!adapters\/ai')[^']*(repository|db|service|bookings|jobs)[^']*'/i);
});
