import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { describe, expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { sanitize, type Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { PostgresOfferingRepository } from './offering.repository.postgres';

// Needs a migrated and seeded database (reference categories) and the jeeker_app login. Skipped when the variable is not set.
const url = process.env.TEST_APP_DATABASE_URL;

const input = {
  rate_cents: 15000,
  currency: 'ZAR',
  base_location: { lat: -33.92, lng: 18.42 },
  max_distance_km: 25,
  availability: { days: ['mon' as const, 'wed' as const] },
};

function fixture() {
  const client = new Client({ connectionString: url });
  // One connection in an outer transaction, rolled back at the end. Savepoints mirror db.ts scopes.
  const db: Db = {
    asUser: (userId, fn) => scoped(userId, 'off', fn),
    asSystem: (fn) => scoped('', 'on', fn),
  };
  async function scoped<T>(userId: string, system: 'on' | 'off', fn: (tx: Client) => Promise<T>) {
    await client.query('savepoint t');
    try {
      await client.query(
        "select set_config('app.user_id', $1, true), set_config('app.system', $2, true)",
        [userId, system],
      );
      const result = await fn(client);
      await client.query('release savepoint t');
      return result;
    } catch (error) {
      await client.query('rollback to savepoint t');
      throw sanitize(error);
    }
  }
  const users = new PostgresUserRepository(db);
  const repo = new PostgresOfferingRepository(db);
  const worker = async (types: ('client' | 'worker')[] = ['worker']) => {
    const { id } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    await users.updateTypes(id, types);
    return id;
  };
  const categories = async (userId: string) =>
    await new PostgresJobRepository(db).listCategories(userId);
  return { client, repo, worker, categories, db };
}

describe.skipIf(!url)('PostgresOfferingRepository', () => {
  async function run(test: (f: ReturnType<typeof fixture>) => Promise<void>) {
    const f = fixture();
    await f.client.connect();
    await f.client.query('begin');
    try {
      await test(f);
    } finally {
      await f.client.query('rollback');
      await f.client.end();
    }
  }

  test('the owner creates, updates and lists offerings with different rates', () =>
    run(async ({ repo, worker, categories }) => {
      const id = await worker();
      const [a, b] = await categories(id);
      const first = await repo.save(id, a!.id, input);
      expect(first).toMatchObject({
        created: true,
        offering: { rate_cents: 15000, is_active: true, jobs_completed: 0 },
      });
      const second = await repo.save(id, b!.id, { ...input, rate_cents: 30000 });
      expect(second).toMatchObject({ created: true });
      const again = await repo.save(id, a!.id, { ...input, rate_cents: 20000, is_active: false });
      expect(again).toMatchObject({
        created: false,
        offering: { rate_cents: 20000, is_active: false, availability: { days: ['mon', 'wed'] } },
      });
      const kept = await repo.save(id, a!.id, { ...input, rate_cents: null });
      expect(kept).toMatchObject({ offering: { rate_cents: null, is_active: false } });
      const listed = await repo.list(id);
      expect(listed.map((o) => o.category_name)).toEqual([a!.name, b!.name].sort());
      expect(listed.find((o) => o.category_id === b!.id)?.rate_cents).toBe(30000);
      expect(listed[0]?.base_location.lat).toBeCloseTo(-33.92);
    }));

  test('lists offerings created with the database availability default', () =>
    run(async ({ db, repo, worker, categories }) => {
      const id = await worker();
      const [category] = await categories(id);
      await db.asUser(id, (tx) =>
        tx.query(
          `insert into public.offerings (worker_id, category_id, base_location, max_distance_km)
           values ($1, $2, ST_SetSRID(ST_MakePoint(18.42, -33.92), 4326)::geography, 25)`,
          [id, category!.id],
        ),
      );
      expect(await repo.list(id)).toMatchObject([{ availability: { days: [] } }]);
    }));

  test('another worker sees none of it and cannot overwrite it', () =>
    run(async ({ repo, worker, categories }) => {
      const owner = await worker();
      const other = await worker();
      const [a] = await categories(owner);
      await repo.save(owner, a!.id, input);
      expect(await repo.list(other)).toEqual([]);
      const theirs = await repo.save(other, a!.id, { ...input, rate_cents: 1 });
      expect(theirs).toMatchObject({ created: true });
      expect((await repo.list(owner))[0]?.rate_cents).toBe(15000);
    }));

  test('a user who is not a worker is refused by row-level security', () =>
    run(async ({ repo, worker, categories }) => {
      const client = await worker(['client']);
      const [a] = await categories(client);
      await expect(repo.save(client, a!.id, input)).rejects.toMatchObject({ code: '42501' });
    }));

  test('stores, exposes and removes offering media under the API role', () =>
    run(async ({ repo, worker, categories }) => {
      const owner = await worker();
      const other = await worker();
      const client = await worker(['client']);
      const [category] = await categories(owner);
      const categoryId = category!.id;
      await repo.save(owner, categoryId, input);
      await repo.save(other, categoryId, input);
      const offeringId = (await repo.findOfferingId(owner, categoryId))!;
      const first = await repo.addMedia(owner, offeringId, 'photo', async () => 'test/photo.jpg');
      const second = await repo.addMedia(owner, offeringId, 'clip', async () => 'test/clip.mp4');
      expect(first).toMatchObject({ kind: 'photo', file_path: 'test/photo.jpg' });
      expect(second).toMatchObject({ kind: 'clip', file_path: 'test/clip.mp4' });
      if (typeof first === 'string') throw new Error(first);
      expect(await repo.listMedia(client, owner, true)).toEqual([first, second]);
      expect(await repo.removeMedia(other, categoryId, first.id)).toBe(false);
      expect(await repo.removeMedia(owner, categoryId, first.id)).toBe(true);
      await repo.save(owner, categoryId, { ...input, is_active: false });
      expect(await repo.listMedia(client, owner, true)).toEqual([]);
      expect(await repo.listMedia(owner, owner, false)).toEqual([second]);
    }));

  test('an unknown category is not_found', () =>
    run(async ({ repo, worker }) => {
      expect(await repo.save(await worker(), randomUUID(), input)).toBe('not_found');
    }));
});
