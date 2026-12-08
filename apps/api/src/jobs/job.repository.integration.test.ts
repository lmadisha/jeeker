import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { sanitize, type Db } from '../db';
import { PostgresJobRepository } from './job.repository.postgres';
import type { NewJob } from './job.repository';

// Needs a migrated and seeded database (reference categories) and the jeeker_app login. Skipped when the variable is not set.
const url = process.env.TEST_APP_DATABASE_URL;

describe.skipIf(!url)('PostgresJobRepository (jeeker_app, row-level security on)', () => {
  const client = new Client({ connectionString: url });
  // One outer transaction that is rolled back, so no row is left behind. Same settings as the real db.ts.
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
  const repo = new PostgresJobRepository(db);
  const phone = () => `+2783${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const newClient = async () => {
    const { id } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(id, ['client']);
    return id;
  };
  const job = (categoryId: string, status: NewJob['status'] = 'open'): NewJob => ({
    category_id: categoryId,
    title: 'Set out tables',
    description: 'Twenty tables.',
    starts_at: '2030-01-01T08:00:00.000Z',
    location: { lat: -33.92, lng: 18.42 },
    address: '1 Fictional Road',
    price_cents: 25000,
    currency: 'ZAR',
    workers_needed: 2,
    status,
  });
  const categories = async (userId: string) => {
    const all = await repo.listCategories(userId);
    return { plain: all.find((c) => !c.needs_review)!, review: all.find((c) => c.needs_review)! };
  };

  beforeAll(() => client.connect());
  afterAll(() => client.end());
  beforeEach(() => client.query('begin'));
  afterEach(() => client.query('rollback'));

  test('lists active categories and finds one by id', async () => {
    const me = await newClient();
    const { plain, review } = await categories(me);
    expect(plain && review).toBeTruthy();
    expect(await repo.findCategory(me, plain.id)).toEqual(plain);
    expect(await repo.findCategory(me, '00000000-0000-4000-8000-00000000dead')).toBeNull();
  });

  test('create saves the job for the signed-in client and returns it with the place as lat and lng', async () => {
    const me = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, job(plain.id));
    expect(saved).toMatchObject({
      category_id: plain.id,
      title: 'Set out tables',
      starts_at: '2030-01-01T08:00:00.000Z',
      price_cents: 25000,
      currency: 'ZAR',
      workers_needed: 2,
      status: 'open',
      address: '1 Fictional Road',
    });
    expect(saved.location.lat).toBeCloseTo(-33.92);
    expect(saved.location.lng).toBeCloseTo(18.42);
    const stored = await db.asSystem((tx) => tx.query('select client_id, accepting_applications, country from jobs where id = $1', [saved.id]));
    expect(stored.rows[0]).toEqual({ client_id: me, accepting_applications: true, country: 'ZA' });
  });

  test('a category that needs review takes in_review, and the policy refuses open', async () => {
    const me = await newClient();
    const { review } = await categories(me);
    expect((await repo.create(me, job(review.id, 'in_review'))).status).toBe('in_review');
    await expect(repo.create(me, job(review.id, 'open'))).rejects.toMatchObject({ code: '42501' });
  });

  const rawInsert = (userId: string, ownerId: string, categoryId: string) =>
    db.asUser(userId, (tx) =>
      tx.query(
        `insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
         values ($1, $2, 't', 'd', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'a', 100)`,
        [ownerId, categoryId],
      ),
    );

  test('the insert policy refuses a job in another client name and one from a user who is not a client', async () => {
    const me = await newClient();
    const other = await newClient();
    const worker = (await users.findOrCreateByPhone(phone())).id;
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(me);
    await expect(rawInsert(other, me, plain.id)).rejects.toMatchObject({ code: '42501' });
    await expect(rawInsert(worker, worker, plain.id)).rejects.toMatchObject({ code: '42501' });
  });

  test('one client cannot read or change another client job', async () => {
    const me = await newClient();
    const other = await newClient();
    const { plain, review } = await categories(me);
    const held = await repo.create(me, job(review.id, 'in_review'));
    const open = await repo.create(me, job(plain.id));

    const read = (userId: string, id: string) =>
      db.asUser(userId, (tx) => tx.query('select id from jobs where id = $1', [id])).then((r) => r.rowCount);
    expect(await read(me, held.id)).toBe(1);
    expect(await read(other, held.id)).toBe(0); // in review: only the owner sees it
    expect(await read(other, open.id)).toBe(1); // open jobs are browsable by design

    const change = (userId: string, id: string) =>
      db.asUser(userId, (tx) => tx.query("update jobs set title = 'changed' where id = $1", [id])).then((r) => r.rowCount);
    expect(await change(other, held.id)).toBe(0);
    expect(await change(other, open.id)).toBe(0);
    expect(await change(me, open.id)).toBe(1);
    const title = await db.asSystem((tx) => tx.query('select title from jobs where id = $1', [held.id]));
    expect(title.rows[0]).toEqual({ title: 'Set out tables' });
  });

  async function apply(jobId: string, categoryId: string, withdrawn = false) {
    const worker = (await users.findOrCreateByPhone(phone())).id;
    await users.updateTypes(worker, ['worker']);
    return db.asUser(worker, async (tx) => {
      const offering = await tx.query<{ id: string }>(
        "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)') returning id",
        [worker, categoryId],
      );
      const application = await tx.query<{ id: string }>(
        'insert into applications (job_id, offering_id, worker_id) values ($1, $2, $3) returning id',
        [jobId, offering.rows[0]!.id, worker],
      );
      const id = application.rows[0]!.id;
      if (withdrawn) await tx.query("update applications set status = 'withdrawn' where id = $1", [id]);
      return { id, worker };
    });
  }

  test('lists own jobs and counts non-withdrawn applications under the job owner policy', async () => {
    const me = await newClient();
    const other = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, job(plain.id));
    await repo.create(other, job(plain.id));
    await apply(saved.id, plain.id);
    await apply(saved.id, plain.id, true);
    expect(await repo.listOwn(me)).toMatchObject([{ id: saved.id }]);
    expect(await repo.findOwn(other, saved.id)).toBeNull();
    expect(await repo.detail(me, saved.id)).toMatchObject({ applicant_count: 1, has_booking: false });
    expect(await repo.updateOwn(me, saved.id, { title: 'Move chairs' })).toMatchObject({ title: 'Move chairs' });
    expect(await repo.cancelOwn(me, saved.id)).toMatchObject({ status: 'cancelled' });
    expect(await repo.detail(me, saved.id)).toMatchObject({ applicant_count: 1 });
  });

  test('even an awaiting-payment booking bars an otherwise editable and cancellable job', async () => {
    const me = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, job(plain.id));
    const applicant = await apply(saved.id, plain.id);
    await db.asUser(me, (tx) => tx.query(
      `insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
       values ($1, $2, $3, $4, $5, 3750, $6, $7)`,
      [saved.id, applicant.id, me, applicant.worker, saved.price_cents, saved.currency, saved.starts_at],
    ));
    expect(await repo.detail(me, saved.id)).toMatchObject({ has_booking: true });
    expect(await repo.updateOwn(me, saved.id, { title: 'Move chairs' })).toBe('job_not_open');
    expect(await repo.cancelOwn(me, saved.id)).toBe('job_not_open');
  });
});
