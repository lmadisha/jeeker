import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { PROFILE_PHOTO_READ_TTL_SECONDS } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import type { UserAccount } from '../accounts/user.repository';
import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryOfferingRepository } from '../offerings/offering.repository.fake';
import { createApiServer } from '../server';
import { InMemoryProfileRepository } from './profile.repository.fake';

const id = (n: number | string) => `${n}`.repeat(8) + '-1111-4111-8111-' + `${n}`.repeat(12);
const [CLIENT, SAM, NEWBIE, BOTH, GONE, SUSPENDED, BLANK] = [1, 2, 3, 4, 5, 6, 7].map(id) as [string, string, string, string, string, string, string];
const [CLEANING, GARDEN, PAINT] = [8, 9, 'a'].map(id) as [string, string, string];

const user = (userId: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id: userId,
  types: ['worker'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

const photoPath = 'profile-photos/sam.jpg';

function setup(storage = new FakeStorageAdapter()) {
  const users = new InMemoryUserRepository([
    user(CLIENT, { types: ['client'] }),
    user(SAM, { firstName: 'Sam', surname: 'Private', photoPath } as Partial<UserAccount>),
    user(NEWBIE, { firstName: 'Nia', idVerified: false }),
    user(BOTH, { types: ['client', 'worker'] }),
    user(GONE, { types: ['worker'], suspended: true }),
    user(SUSPENDED, { types: ['client'], suspended: true }),
    user(BLANK, { types: [] }),
  ]);
  const profiles = new InMemoryProfileRepository(users);
  const rate = { rate_cents: 15000, currency: 'ZAR', rating_avg: null };
  const review = { stars: 5, comment: 'Tidy work', author_first_name: 'Lebo', created_at: '2026-12-12T08:00:00.000Z' };
  profiles.seedOffering(SAM, { category_id: GARDEN, category_name: 'Gardening', jobs_completed: 2, ...rate, rating_avg: 5, recent_reviews: [review] });
  profiles.seedOffering(SAM, { category_id: PAINT, category_name: 'Painting', jobs_completed: 2, ...rate });
  profiles.seedOffering(SAM, { category_id: CLEANING, category_name: 'Cleaning', jobs_completed: 5, ...rate });
  profiles.seedOffering(SAM, { category_id: id(0), category_name: 'Retired', jobs_completed: 9, ...rate }, false);
  profiles.seedOffering(NEWBIE, { category_id: GARDEN, category_name: 'Gardening', jobs_completed: 0, rate_cents: null, currency: 'ZAR', rating_avg: null });
  const server = createApiServer({
    auth: new FakeAuthAdapter({ client: CLIENT, sam: SAM, newbie: NEWBIE, both: BOTH, suspended: SUSPENDED, blank: BLANK }),
    users,
    profiles,
    storage,
  }).listen(0, '127.0.0.1');
  return { server, port: once(server, 'listening').then(() => (server.address() as AddressInfo).port) };
}

interface Body {
  error: { code: string };
  profile: {
    photo_url: string | null;
    offerings: { category_name: string; recent_reviews: unknown[] }[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

const open: ReturnType<typeof setup>[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.server.close();
});

async function get(path: string, token?: string, storage?: FakeStorageAdapter) {
  const env = setup(storage);
  open.push(env);
  const response = await fetch(`http://127.0.0.1:${await env.port}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as Body };
}
const profile = (workerId: string, token = 'client', storage?: FakeStorageAdapter) =>
  get(`/v1/workers/${workerId}/profile`, token, storage);

test('401 without a signed-in user', async () => {
  const { status, body } = await get(`/v1/workers/${SAM}/profile`);
  expect(status).toBe(401);
  expect(body.error.code).toBe('unauthenticated');
});

test('403 for a suspended user and for a user with no type yet', async () => {
  for (const token of ['suspended', 'blank']) {
    const { status, body } = await profile(SAM, token);
    expect(status).toBe(403);
    expect(body.error.code).toBe(token === 'suspended' ? 'account_suspended' : 'permission_denied');
  }
});

test('404 for a malformed id, an unknown user, a client-only user and a suspended worker', async () => {
  for (const workerId of ['malformed', id(0), CLIENT, GONE]) {
    const { status, body } = await profile(workerId);
    expect(status).toBe(404);
    expect(body.error.code).toBe('not_found');
  }
});

test('200 returns only the public fields, in exactly these keys', async () => {
  const { status, body } = await profile(SAM);
  expect(status).toBe(200);
  expect(Object.keys(body)).toEqual(['profile']);
  expect(Object.keys(body.profile).sort()).toEqual(['badges', 'first_name', 'id', 'new_worker', 'offerings', 'photo_url']);
  expect(body.profile.badges).toEqual({ id_verified: true });
  expect(Object.keys(body.profile.offerings[0]!).sort()).toEqual([
    'category_id', 'category_name', 'currency', 'jobs_completed', 'media', 'rate_cents', 'rating_avg', 'recent_reviews',
  ]);
  expect(JSON.stringify(body)).not.toContain('Private');
});

test('lists only active offerings, most jobs first then by category name, with reviews only where seeded', async () => {
  const { body } = await profile(SAM);
  expect(body.profile.offerings.map((o) => o.category_name)).toEqual(['Cleaning', 'Gardening', 'Painting']);
  expect(body.profile.offerings.map((o) => o.recent_reviews.length)).toEqual([0, 1, 0]);
  expect(body.profile.new_worker).toBe(false);
});

test('each offering carries its recent reviews, with the author first name and date only', async () => {
  const { body } = await profile(SAM);
  const gardening = body.profile.offerings.find((o) => o.category_name === 'Gardening');
  expect(gardening?.recent_reviews).toEqual([
    { stars: 5, comment: 'Tidy work', author_first_name: 'Lebo', created_at: '2026-12-12T08:00:00.000Z' },
  ]);
});

test('includes an offering saved through the offerings repository', async () => {
  const users = new InMemoryUserRepository([user(SAM)]);
  const offerings = new InMemoryOfferingRepository([
    { id: GARDEN, name: 'Gardening', needs_review: false },
  ]);
  const profiles = new InMemoryProfileRepository(users, offerings.offerings);
  await offerings.save(SAM, GARDEN, {
    rate_cents: 15000,
    currency: 'ZAR',
    base_location: { lat: -33.92, lng: 18.42 },
    max_distance_km: 25,
    availability: { days: ['mon'] },
  });

  expect((await profiles.findWorker(CLIENT, SAM))?.offerings).toEqual([
    { category_id: GARDEN, category_name: 'Gardening', rate_cents: 15000, currency: 'ZAR', jobs_completed: 0, rating_avg: null, recent_reviews: [] },
  ]);
});

test('new_worker is true when no offering has a completed job, also with no offerings', async () => {
  expect((await profile(NEWBIE)).body.profile).toMatchObject({ new_worker: true, badges: { id_verified: false } });
  expect((await profile(BOTH)).body.profile).toMatchObject({ new_worker: true, offerings: [] });
});

test('a worker can read their own profile', async () => {
  expect((await profile(SAM, 'sam')).status).toBe(200);
});

test('photo_url is a signed link, and null when signing fails', async () => {
  const storage = new FakeStorageAdapter();
  const signed = await storage.signedReadUrl(photoPath, PROFILE_PHOTO_READ_TTL_SECONDS);
  expect((await profile(SAM, 'client', storage)).body.profile.photo_url).toBe(signed);
  vi.spyOn(storage, 'signedReadUrl').mockRejectedValueOnce(new Error('signing failed'));
  const failed = await profile(SAM, 'client', storage);
  expect(failed.status).toBe(200);
  expect(failed.body.profile.photo_url).toBeNull();
});

test('405 for a method other than GET', async () => {
  const env = setup();
  open.push(env);
  const response = await fetch(`http://127.0.0.1:${await env.port}/v1/workers/${SAM}/profile`, { method: 'POST' });
  expect(response.status).toBe(405);
});
