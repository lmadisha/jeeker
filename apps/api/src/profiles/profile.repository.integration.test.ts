import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { describe, expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { sanitize, type Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { PostgresProfileRepository } from './profile.repository.postgres';
import { ProfileService } from './profile.service';

// Needs a migrated and seeded database (reference categories) and the jeeker_app login. Skipped when the variable is not set.
const url = process.env.TEST_APP_DATABASE_URL;

function fixture() {
  const client = new Client({ connectionString: url });
  const db: Db = {
    asUser: (userId, fn) => scoped(userId, 'off', fn),
    asSystem: (fn) => scoped('', 'on', fn),
  };
  async function scoped<T>(userId: string, system: 'on' | 'off', fn: (tx: Client) => Promise<T>) {
    await client.query('savepoint t');
    try {
      await client.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [userId, system]);
      const result = await fn(client);
      await client.query('release savepoint t');
      return result;
    } catch (error) {
      await client.query('rollback to savepoint t');
      throw sanitize(error);
    }
  }
  const users = new PostgresUserRepository(db);
  const service = new ProfileService(new PostgresProfileRepository(db));
  const newUser = async (types: ('client' | 'worker')[]) => {
    const { id } = await users.findOrCreateByPhone(`test:${randomUUID()}`);
    await users.updateTypes(id, types);
    return id;
  };
  const offer = (workerId: string, categoryId: string, over: { rate?: number; done?: number; active?: boolean } = {}) =>
    db.asSystem((tx) =>
      tx.query(
        `insert into offerings (worker_id, category_id, base_location, rate_cents, jobs_completed, is_active)
         values ($1, $2, 'SRID=4326;POINT(18 -33)', $3, $4, $5)`,
        [workerId, categoryId, over.rate ?? null, over.done ?? 0, over.active ?? true],
      ),
    );
  return { client, db, users, service, newUser, offer, categories: (userId: string) => new PostgresJobRepository(db).listCategories(userId) };
}

const profileTest = test.extend<{ f: ReturnType<typeof fixture> }>({
  f: async ({}, use) => {
    const f = fixture();
    try {
      await f.client.connect();
      await f.client.query('begin');
      await use(f);
    } finally {
      await f.client.end();
    }
  },
});

describe.skipIf(!url)('PostgresProfileRepository (jeeker_app, row-level security on)', () => {
  profileTest('shows a worker to a client with active offerings only, ordered, and no private fields', async ({ f }) => {
    const [client, worker] = [await f.newUser(['client']), await f.newUser(['worker'])];
    const [a, b, c] = (await f.categories(client)).slice(0, 3);
    await f.offer(worker, a!.id, { rate: 15000, done: 1 });
    await f.offer(worker, b!.id, { done: 4 });
    await f.offer(worker, c!.id, { active: false, done: 9 });
    const found = await f.service.worker(client, worker);
    expect(found?.id).toBe(worker);
    expect(found?.new_worker).toBe(false);
    expect(found?.offerings.map((o) => [o.category_id, o.rate_cents, o.jobs_completed])).toEqual([
      [b!.id, null, 4],
      [a!.id, 15000, 1],
    ]);
    expect(Object.keys(found!).sort()).toEqual(['first_name', 'id', 'id_verified', 'new_worker', 'offerings', 'photo_path']);
  });

  profileTest('is a new worker until a category has a completed job', async ({ f }) => {
    const [client, worker] = [await f.newUser(['client']), await f.newUser(['worker'])];
    await f.offer(worker, (await f.categories(client))[0]!.id);
    expect((await f.service.worker(client, worker))?.new_worker).toBe(true);
  });

  profileTest('returns null for an unknown user, a client-only user and a suspended worker', async ({ f }) => {
    const [client, other, worker] = [await f.newUser(['client']), await f.newUser(['client']), await f.newUser(['worker'])];
    expect(await f.service.worker(client, randomUUID())).toBeNull();
    expect(await f.service.worker(client, other)).toBeNull();
    await f.db.asSystem((tx) => tx.query('update users set suspended_at = now() where id = $1', [worker]));
    expect(await f.service.worker(client, worker)).toBeNull();
  });
});
