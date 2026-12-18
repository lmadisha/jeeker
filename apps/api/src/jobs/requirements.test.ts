import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { InMemoryAdminVerificationRepository } from '../admin-verifications/verification.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import { InMemoryIdDocumentRepository } from '../id-documents/id-document.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { InMemoryJobRepository } from './job.repository.fake';

const NOW = Date.parse('2026-12-08T10:00:00Z');
const category = { id: '11111111-1111-4111-8111-111111111111', name: 'Event setup', needs_review: false };
const requirement = { id: '00000000-0000-4000-8000-000000000001', name: 'Safety certificate', categoryId: category.id, isActive: true };
const inactive = { ...requirement, id: '00000000-0000-4000-8000-000000000002', name: 'Old rule', isActive: false };
// Loose on purpose: each test reads only the fields it checks.
type Body = { id?: string; job: { requirements: unknown }; error: { code: string }; verifications: { id: string }[] };
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture(requirements = [requirement, inactive]) {
  const account = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
    id, types: ['client'], adminLevel: null, idVerified: true, hasPayoutAccount: false,
    phone: `fixture:${id}`,
    emailVerified: true,
    suspended: false, detailsComplete: true, ...over,
  });
  const users = new InMemoryUserRepository([
    account('client'), account('worker', { types: ['worker'] }), account('mod', { adminLevel: 'moderator' }),
  ]);
  const offerings = new InMemoryOfferingRepository([category]);
  await offerings.save('worker', category.id, {
    rate_cents: 12000, currency: 'ZAR', base_location: { lat: -33.92, lng: 18.42 },
    max_distance_km: 25, availability: { days: [] }, is_active: true,
  });
  const certificates = new InMemoryCertificateRepository(offerings, requirements);
  const jobs = new InMemoryJobRepository([category], () => NOW, users, offerings.offerings, undefined, undefined, certificates);
  const notifications = new InMemoryNotificationRepository();
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: 'client', worker: 'worker', mod: 'mod' }),
    users, jobs, offerings, certificates, notifications, now: () => NOW,
    adminVerifications: new InMemoryAdminVerificationRepository(new InMemoryIdDocumentRepository(), users, notifications, certificates),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, token: string, body?: unknown, key?: string) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`, ...(key && { 'Idempotency-Key': key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as Body };
  };
  const posted = await call('POST', '/v1/jobs', 'client', {
    category_id: category.id, title: 'Set out tables', description: 'Twenty tables.', starts_at: '2026-12-20T08:00:00Z',
    location: { lat: -33.92, lng: 18.42 }, address: '1 Fictional Road', price_cents: 25000, currency: 'ZAR', workers_needed: 2,
  });
  const job = posted.body.id!;
  const detail = async () => (await call('GET', `/v1/jobs/open/${job}?lat=-33.92&lng=18.42`, 'worker')).body.job.requirements;
  const apply = (key: string) => call('POST', `/v1/jobs/${job}/applications`, 'worker', {}, key);
  return { call, certificates, detail, apply, job };
}

test('a worker without the certificate cannot apply, and can after approval', async () => {
  const { call, certificates, detail, apply } = await fixture();
  expect(await detail()).toEqual([{ id: requirement.id, name: 'Safety certificate', status: 'needed' }]);
  const refused = await apply('first');
  expect(refused.status).toBe(409);
  expect(refused.body.error).toMatchObject({ code: 'requirement_missing', details: { requirements: ['Safety certificate'] } });

  await certificates.submit('worker', requirement.id, 'certificates/worker/x', async () => {});
  expect(await detail()).toEqual([{ id: requirement.id, name: 'Safety certificate', status: 'pending' }]);
  expect((await apply('second')).body.error.code).toBe('requirement_missing');

  const queue = await call('GET', '/v1/admin/verifications', 'mod');
  const item = queue.body.verifications[0]!;
  expect(item).toMatchObject({ kind: 'certificate', requirementName: 'Safety certificate' });
  const decided = await call('POST', `/v1/admin/certificates/${item.id}/decision`, 'mod', { decision: 'approve' }, 'decide');
  expect(decided.status).toBe(200);
  expect(await detail()).toEqual([{ id: requirement.id, name: 'Safety certificate', status: 'approved' }]);
  // The earlier refusal was not cached under its key, so a retry with the same key now succeeds.
  expect((await apply('first')).status).toBe(201);
});

test('a rejected certificate still blocks applying and shows as needed', async () => {
  const { call, certificates, detail, apply } = await fixture();
  await certificates.submit('worker', requirement.id, 'certificates/worker/x', async () => {});
  const item = (await call('GET', '/v1/admin/verifications', 'mod')).body.verifications[0]!;
  await call('POST', `/v1/admin/certificates/${item.id}/decision`, 'mod', { decision: 'reject', reason: 'Blurry' }, 'decide');
  expect(await detail()).toEqual([{ id: requirement.id, name: 'Safety certificate', status: 'needed' }]);
  expect((await apply('retry')).body.error.code).toBe('requirement_missing');
});

test('a category with no active requirement needs nothing', async () => {
  const { detail, apply } = await fixture([inactive]);
  expect(await detail()).toEqual([]);
  expect((await apply('free')).status).toBe(201);
});

test('FR-25 drafting a note is refused like applying while a certificate is missing', async () => {
  const { call, job, certificates } = await fixture();
  const draft = () => call('POST', `/v1/jobs/${job}/draft-note`, 'worker');
  const refused = await draft();
  expect(refused.status).toBe(409);
  expect(refused.body.error).toMatchObject({ code: 'requirement_missing', details: { requirements: ['Safety certificate'] } });
  expect((await call('GET', '/v1/applications/mine', 'worker')).body).toEqual({ applications: [] });
  await certificates.submit('worker', requirement.id, 'certificates/worker/x', async () => {});
  expect((await draft()).status).toBe(409);
});
