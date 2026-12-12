import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryAdminAuditRepository } from '../admin-audit/audit.repository.fake';
import { InMemoryCertificateRepository } from '../certificates/certificate.repository.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { InMemoryAdminCategoryRepository } from './category.repository.fake';

const ids = {
  client: '10000000-0000-4000-8000-000000000001',
  worker: '10000000-0000-4000-8000-000000000002',
  moderator: '10000000-0000-4000-8000-000000000004',
  support: '10000000-0000-4000-8000-000000000005',
  finance: '10000000-0000-4000-8000-000000000006',
  super: '10000000-0000-4000-8000-000000000007',
  suspended: '10000000-0000-4000-8000-000000000008',
};
const gardening = '20000000-0000-4000-8000-000000000001';
const safety = '30000000-0000-4000-8000-000000000001';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (response: Response) => response.json() as Promise<any>;
const servers: ReturnType<typeof createApiServer>[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function fixture() {
  const account = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
    id, types: [], adminLevel: null, idVerified: false, hasPayoutAccount: false,
    suspended: false, detailsComplete: true, firstName: id.slice(-1), ...over,
  });
  const accounts = [
    account(ids.client, { types: ['client'] }),
    account(ids.worker, { types: ['worker'] }),
    account(ids.moderator, { adminLevel: 'moderator' }),
    account(ids.support, { adminLevel: 'support' }),
    account(ids.finance, { adminLevel: 'finance' }),
    account(ids.super, { adminLevel: 'super_admin', firstName: 'Sue' }),
    account(ids.suspended, { adminLevel: 'super_admin', suspended: true }),
  ];
  const users = new InMemoryUserRepository(accounts);
  // One array backs Post a job, Add a category and the console, as in dev.ts.
  const categories = [{ id: gardening, name: 'Gardening', needs_review: false }];
  const requirements = [{ id: safety, categoryId: gardening, name: 'Safety certificate', isActive: true }];
  const offerings = new InMemoryOfferingRepository(categories);
  const jobs = new InMemoryJobRepository(categories, undefined, users);
  const adminCategories = new InMemoryAdminCategoryRepository(users, categories, requirements);
  const server = createApiServer({
    auth: new FakeAuthAdapter(Object.fromEntries(accounts.map((user) => [user.id, user.id]))),
    users,
    offerings,
    certificates: new InMemoryCertificateRepository(offerings, requirements),
    jobs,
    adminCategories,
    adminAudit: new InMemoryAdminAuditRepository(users, { audit: () => adminCategories.audit }),
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (method: string, url: string, actor: string, body?: unknown, key: string | null = 'key') =>
    fetch(origin + url, {
      method,
      headers: {
        Authorization: `Bearer ${actor}`,
        'Content-Type': 'application/json',
        ...(key === null ? {} : { 'Idempotency-Key': key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { send, adminCategories, jobs, offerings };
}

const category = { name: 'Painting', needsReview: true, isActive: true };

test.each([ids.client, ids.worker, ids.support, ids.finance, ids.moderator, ids.suspended])(
  'refuses %s every categories route',
  async (actor) => {
    const { send, adminCategories } = await fixture();
    expect((await send('GET', '/v1/admin/categories', actor)).status).toBe(403);
    expect((await send('POST', '/v1/admin/categories', actor, category)).status).toBe(403);
    expect((await send('PUT', `/v1/admin/categories/${gardening}`, actor, category)).status).toBe(403);
    const requirement = { name: 'Ladder training', isActive: true };
    expect((await send('POST', `/v1/admin/categories/${gardening}/requirements`, actor, requirement)).status).toBe(403);
    expect((await send('PUT', `/v1/admin/categories/${gardening}/requirements/${safety}`, actor, requirement)).status).toBe(403);
    expect(adminCategories.audit).toEqual([]);
  },
);

test('a super admin lists, creates and edits categories and requirements, each change audited once', async () => {
  const { send, adminCategories } = await fixture();
  const listed = await json(await send('GET', '/v1/admin/categories', ids.super));
  expect(listed.categories).toEqual([
    {
      id: gardening, name: 'Gardening', needsReview: false, isActive: true,
      requirements: [{ id: safety, name: 'Safety certificate', isActive: true }],
    },
  ]);

  const created = await send('POST', '/v1/admin/categories', ids.super, { ...category, name: '  Painting ' }, 'a');
  expect(created.status).toBe(201);
  const { category: painting } = await json(created);
  expect(painting).toEqual({ id: expect.any(String), name: 'Painting', needsReview: true, isActive: true });

  const renamed = await send('PUT', `/v1/admin/categories/${painting.id}`, ids.super, { ...category, name: 'House painting', isActive: false }, 'b');
  expect(renamed.status).toBe(200);
  expect((await json(renamed)).category).toMatchObject({ name: 'House painting', isActive: false });

  const added = await send('POST', `/v1/admin/categories/${painting.id}/requirements`, ids.super, { name: 'Paint safety', isActive: true }, 'c');
  expect(added.status).toBe(201);
  const { requirement } = await json(added);
  const off = await send('PUT', `/v1/admin/categories/${painting.id}/requirements/${requirement.id}`, ids.super, { name: 'Paint safety', isActive: false }, 'd');
  expect(off.status).toBe(200);
  expect((await json(off)).requirement).toEqual({ id: requirement.id, name: 'Paint safety', isActive: false });

  expect(adminCategories.audit.map((row) => [row.action, row.actorId, row.details])).toEqual([
    ['category.create', ids.super, { to: { name: 'Painting', needs_review: true, is_active: true } }],
    ['category.update', ids.super, { from: { name: 'Painting', is_active: true }, to: { name: 'House painting', is_active: false } }],
    ['category_requirement.create', ids.super, { to: { category_id: painting.id, name: 'Paint safety', is_active: true } }],
    ['category_requirement.update', ids.super, { from: { is_active: true }, to: { is_active: false } }],
  ]);
  const all = (await json(await send('GET', '/v1/admin/categories', ids.super))).categories;
  expect(all.map((c: { name: string }) => c.name)).toEqual(['Gardening', 'House painting']);
});

test('a new category reaches Post a job and Add a category, and a deactivated one leaves them', async () => {
  const { send } = await fixture();
  const names = async () =>
    (await json(await send('GET', '/v1/categories', ids.client, undefined, null))).categories.map(
      (c: { name: string }) => c.name,
    );
  expect(await names()).toEqual(['Gardening']);
  const created = await json(await send('POST', '/v1/admin/categories', ids.super, category, 'a'));
  expect(await names()).toEqual(['Gardening', 'Painting']);
  const response = await send('GET', '/v1/categories', ids.worker, undefined, null);
  expect(response.headers.get('cache-control')).toBe('no-store');
  // The worker can add the new category as an offering.
  const offering = {
    rate_cents: 15000, currency: 'ZAR', base_location: { lat: -33.92, lng: 18.42 },
    max_distance_km: 25, availability: { days: ['mon'] },
  };
  expect((await send('PUT', `/v1/me/offerings/${created.category.id}`, ids.worker, offering, 'o')).status).toBe(201);
  await send('PUT', `/v1/admin/categories/${created.category.id}`, ids.super, { ...category, isActive: false }, 'b');
  expect(await names()).toEqual(['Gardening']);
});

test('refuses a taken name in any case, bad bodies, unknown ids and a requirement under another category', async () => {
  const { send, adminCategories } = await fixture();
  const taken = await send('POST', '/v1/admin/categories', ids.super, { ...category, name: 'gardening' }, 'a');
  expect(taken.status).toBe(409);
  expect((await json(taken)).error.code).toBe('name_taken');
  const other = await json(await send('POST', '/v1/admin/categories', ids.super, category, 'b'));
  expect((await send('PUT', `/v1/admin/categories/${other.category.id}`, ids.super, { ...category, name: 'GARDENING' }, 'c')).status).toBe(409);

  const bad = [
    { ...category, name: 'x' },
    { ...category, name: 'x'.repeat(61) },
    { ...category, name: '   ' },
    { ...category, name: 5 },
    { ...category, needsReview: 'yes' },
    { name: 'Roofing', needsReview: false },
    { ...category, extra: 1 },
  ];
  for (const body of bad) expect((await send('POST', '/v1/admin/categories', ids.super, body, 'v')).status).toBe(422);
  const requirementUrl = `/v1/admin/categories/${gardening}/requirements`;
  for (const body of [{ name: 'x', isActive: true }, { name: 'x'.repeat(81), isActive: true }, { name: 'Ladder' }, []]) {
    expect((await send('POST', requirementUrl, ids.super, body, 'w')).status).toBe(422);
  }
  expect((await send('POST', '/v1/admin/categories', ids.super, category, null)).status).toBe(422);
  expect((await send('PUT', '/v1/admin/categories/00000000-0000-4000-8000-0000000000ff', ids.super, category, 'u')).status).toBe(404);
  expect((await send('PUT', '/v1/admin/categories/not-a-uuid', ids.super, category, 'u2')).status).toBe(404);
  expect((await send('POST', '/v1/admin/categories/00000000-0000-4000-8000-0000000000ff/requirements', ids.super, { name: 'Ladder', isActive: true }, 'u3')).status).toBe(404);
  expect((await send('PUT', `${requirementUrl}/${other.category.id}`, ids.super, { name: 'Ladder', isActive: true }, 'u4')).status).toBe(404);
  expect((await send('PUT', `/v1/admin/categories/${other.category.id}/requirements/${safety}`, ids.super, { name: 'Safety', isActive: true }, 'u5')).status).toBe(404);
  expect((await send('DELETE', `/v1/admin/categories/${gardening}`, ids.super)).status).toBe(405);
  expect((await send('PATCH', '/v1/admin/categories', ids.super, category)).status).toBe(405);
  expect(adminCategories.audit).toHaveLength(1);
});

test('retrying a create replays it and writes one category and one audit row', async () => {
  const { send, adminCategories } = await fixture();
  const results = await Promise.all([
    send('POST', '/v1/admin/categories', ids.super, category, 'same'),
    send('POST', '/v1/admin/categories', ids.super, category, 'same'),
  ]);
  expect(results.map((response) => response.status)).toEqual([201, 201]);
  const bodies = await Promise.all(results.map(json));
  expect(bodies[0].category.id).toBe(bodies[1].category.id);
  expect(adminCategories.audit).toHaveLength(1);
  expect((await send('POST', '/v1/admin/categories', ids.super, { ...category, name: 'Other' }, 'same')).status).toBe(409);
  // A repeated update that changes nothing writes no second entry.
  const id = bodies[0].category.id;
  expect((await send('PUT', `/v1/admin/categories/${id}`, ids.super, category, 'x')).status).toBe(200);
  expect(adminCategories.audit).toHaveLength(1);
});
