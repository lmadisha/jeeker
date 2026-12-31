import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { feeCents, type Job } from '@jeeker/shared';
import { Client } from 'pg';
import { describe, expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { PostgresBlockRepository } from '../blocks/block.repository.postgres';
import { createApiServer } from '../server';
import type { AiAdapter } from '../adapters/ai';
import { createDb, createSystemDb, type Db, type Tx } from '../db';
import { rankApplicants } from '../matching/score';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresJobRepository } from './job.repository.postgres';
import type { NewJob } from './job.repository';
import { JobService } from './job.service';
import { parseOpenJobsQuery } from './job.input';

function jobFixture() {
  // Each test owns a connection and an outer transaction.
  const { client, db, systemDb } = testDatabase();
  const users = new PostgresUserRepository(db, systemDb);
  const repo = new PostgresJobRepository(db);
  const phone = () => `test:${randomUUID()}`;
  const verifyWorkerAddress = (worker: string) => db.asUser(worker, async (tx) => {
    const address = `${worker}@example.net`;
    await tx.query('update users set email = $1 where id = $2', [address, worker]);
    await tx.query('select public.confirm_own_email($1)', [address]);
  });
  const newClient = async () => {
    const { id } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(id, ['client']);
    return id;
  };
  // Own categories without requirements, so that no test depends on what else is in the database.
  const ownNames = [randomUUID(), randomUUID(), randomUUID()];
  const createCategories = async () => {
    await client.query(
      'insert into public.categories (name, needs_review) values ($1, false), ($2, false), ($3, true)', ownNames,
    );
  };
  const categories = async (userId: string) => {
    const all = await repo.listCategories(userId);
    const [plain, second, review] = ownNames.map((name) => all.find((c) => c.name === name)!);
    return { plain: plain!, second: second!, review: review! };
  };

  const rawInsert = (userId: string, ownerId: string, categoryId: string) =>
    db.asUser(userId, (tx) =>
      tx.query(
        `insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
         values ($1, $2, 't', 'd', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'a', 100)`,
        [ownerId, categoryId],
      ),
    );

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

  async function book(saved: Job, owner: string, applicant: { id: string; worker: string }) {
    const { rows } = await db.asUser(owner, (tx) => tx.query<{ id: string }>(
      `insert into bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [saved.id, applicant.id, owner, applicant.worker, saved.price_cents, feeCents(saved.price_cents), saved.currency, saved.starts_at],
    ));
    return rows[0]!.id;
  }

  return { client, db, users, repo, phone, newClient, createCategories, categories, rawInsert, apply, book, verifyWorkerAddress };
}

const jobTest = test.extend<{ fixture: ReturnType<typeof jobFixture> }>({
  fixture: async ({}, use) => {
    const fixture = jobFixture();
    try {
      await fixture.client.connect();
      await fixture.client.query('begin');
      await fixture.createCategories();
      await use(fixture);
    } finally {
      // Closing also aborts the transaction if the test was interrupted.
      await fixture.client.end();
    }
  },
});

describe.skipIf(!hasTestDatabase)('PostgresJobRepository (jeeker_app, row-level security on)', () => {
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
  jobTest('saves a limit on applicants, refuses one below the workers needed and removes it', async ({ fixture: { newClient, categories, repo } }) => {
    const me = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, { ...job(plain.id), workers_needed: 2, applicant_cap: 2 });
    expect(saved.applicant_cap).toBe(2);
    expect(await repo.updateOwn(me, saved.id, { workers_needed: 3 })).toEqual({ kind: 'limit_too_low' });
    expect(await repo.updateOwn(me, saved.id, { title: 'Move chairs' })).toMatchObject({ workers_needed: 2, applicant_cap: 2 });
    expect(await repo.updateOwn(me, saved.id, { workers_needed: 3, applicant_cap: null })).toMatchObject({ workers_needed: 3, applicant_cap: null });
    expect(await repo.detail(me, saved.id)).toMatchObject({ applicant_cap: null, applicant_count: 0 });
  });

  jobTest('a full job is closed for others until somebody withdraws', async ({ fixture: { newClient, categories, repo, apply, verifyWorkerAddress } }) => {
    const me = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, { ...job(plain.id), workers_needed: 1, applicant_cap: 1 });
    const first = await apply(saved.id, plain.id);
    const { worker } = await apply((await repo.create(me, job(plain.id))).id, plain.id);
    await verifyWorkerAddress(worker);
    const now = Date.now();
    const query = { ...saved.location, now, q: '', cursor: null, limit: 100, category_id: plain.id };
    const listed = async () => [
      (await repo.listOpen(worker, query)).some(({ id }) => id === saved.id),
      (await repo.listRecommendationCandidates(worker, now)).some((candidate) => candidate.job.id === saved.id),
    ];
    expect(await listed()).toEqual([false, false]);
    expect(await repo.findOpen(worker, saved.id, { ...saved.location, now })).toMatchObject({ applied: false, applications_closed: true });
    expect(await repo.findOpen(first.worker, saved.id, { ...saved.location, now })).toMatchObject({ applied: true, applications_closed: true });
    expect(await repo.draftFacts(worker, saved.id)).toBe('applications_closed');
    expect(await repo.apply(worker, saved.id, null)).toBe('applications_closed');
    expect(await repo.apply(first.worker, saved.id, null)).toBe('already_applied');

    await repo.withdrawApplication(first.worker, first.id);
    expect(await listed()).toEqual([true, true]);
    expect(await repo.apply(worker, saved.id, null)).toMatchObject({ status: 'pending' });
  });

  jobTest('recommends jobs from each offering base and excludes withdrawn applications under RLS', async ({ fixture: { newClient, users, phone, repo, db, categories } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain, second } = await categories(worker);
    const a = plain.id;
    const b = second.id;
    const { rows: [offering] } = await db.asUser(worker, (tx) => tx.query<{ id: string }>(
      `insert into offerings (worker_id, category_id, base_location, max_distance_km, availability)
       values ($1, $2, 'SRID=4326;POINT(24 -31)', 2, '{"days":["tue"]}'),
              ($1, $3, 'SRID=4326;POINT(25 -31)', 2, '{}')
       returning id`, [worker, a, b],
    ));
    const seed = (category: string, lng: number, starts_at = '2030-01-01T08:00:00.000Z') =>
      repo.create(owner, { ...job(category), location: { lat: -31, lng }, starts_at });
    const firstJob = await seed(a, 24);
    const secondJob = await seed(b, 25.012); // about 955 m from the base to its public point
    await seed(a, 25);
    await seed(a, 24, '2030-01-02T08:00:00.000Z');
    const applied = await seed(a, 24);
    await db.asUser(worker, async (tx) => {
      await tx.query('insert into applications (job_id, offering_id, worker_id) values ($1, $2, $3)', [applied.id, offering!.id, worker]);
      await tx.query("update applications set status = 'withdrawn' where job_id = $1", [applied.id]);
    });
    const service = new JobService(repo);
    const results = await service.recommend(worker, Date.parse('2030-01-01T00:00:00Z'));
    expect(results.jobs.map(({ id, distance_m }) => ({ id, distance_m }))).toEqual([
      { id: firstJob.id, distance_m: 0 }, { id: secondJob.id, distance_m: 1000 },
    ]);
    expect(results.jobs[0]).not.toHaveProperty('address');
    expect(results.jobs[0]).not.toHaveProperty('match');
  });

  test('recommendations return certificate status and exclude blocks in either direction under RLS', async () => {
    const { client, db, newClient, users, phone, repo } = jobFixture();
    const workerPhone = phone();
    const now = Date.parse('2030-01-01T00:00:00Z');
    const server = createApiServer({ auth: new FakeAuthAdapter({ worker: workerPhone }), users, jobs: repo, now: () => now });
    const requirement = { id: randomUUID(), name: 'First aid certificate' };
    try {
      await client.connect();
      await client.query('begin');
      const { rows: [required, plain] } = await client.query<{ id: string }>(
        'insert into public.categories (name) values ($1), ($2) returning id', [randomUUID(), randomUUID()],
      );
      await client.query(
        `insert into public.category_requirements (id, category_id, name, is_active)
         values ($1, $2, $3, true), ($4, $2, 'Retired certificate', false)`,
        [requirement.id, required!.id, requirement.name, randomUUID()],
      );

      const { id: worker } = await users.findOrCreateByPhone(workerPhone);
      await users.updateTypes(worker, ['worker']);
      const free = await newClient();
      const incoming = await newClient();
      const outgoing = await newClient();
      const blocks = new PostgresBlockRepository(db);
      expect(await blocks.set(incoming, worker, true)).toBe(true);
      expect(await blocks.set(worker, outgoing, true)).toBe(true);
      await db.asUser(worker, (tx) => tx.query(
        `insert into public.offerings (worker_id, category_id, base_location)
         values ($1, $2, 'SRID=4326;POINT(18.42 -33.92)'), ($1, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
        [worker, required!.id, plain!.id],
      ));
      const near = await repo.create(free, job(required!.id));
      const far = await repo.create(free, { ...job(plain!.id), location: { lat: -33.91, lng: 18.42 } });
      await repo.create(incoming, job(plain!.id));
      await repo.create(outgoing, job(plain!.id));

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      for (const status of ['needed', 'pending', 'approved'] as const) {
        if (status === 'pending') await db.asUser(worker, (tx) => tx.query(
          'insert into public.certificates (worker_id, requirement_id, storage_path) values ($1, $2, $3)',
          [worker, requirement.id, `certificates/${worker}/fixture`],
        ));
        if (status === 'approved') {
          await client.query('delete from public.certificates where worker_id = $1 and requirement_id = $2', [worker, requirement.id]);
          await client.query(
            `insert into public.certificates (worker_id, requirement_id, storage_path, status, decided_at, decided_by)
             values ($1, $2, $3, 'approved', now(), $4)`,
            [worker, requirement.id, `certificates/${worker}/approved`, free],
          );
        }
        const nearby = { id: near.id, distance_m: 0, requirements: [{ ...requirement, status }] };
        const farther = { id: far.id, distance_m: 1000, requirements: [] };
        expect((await repo.findOpen(worker, near.id, { ...near.location, now }))?.requirements).toEqual(nearby.requirements);
        for (const view of ['', '?view=card']) {
          const response = await fetch(`${base}/v1/recommendations/jobs${view}`, { headers: { Authorization: 'Bearer worker' } });
          expect(response.status).toBe(200);
          const { jobs } = await response.json() as { jobs: object[] };
          expect(jobs).toMatchObject(status === 'approved' ? [nearby, farther] : [farther, nearby]);
          for (const row of jobs) expect(row).not.toHaveProperty('client_id');
        }
      }
    } finally {
      server.close();
      await client.end();
    }
  });

  jobTest('FR-08 withdraws as the worker and keeps only their application history under RLS', async ({ fixture: { newClient, categories, repo, apply, db } }) => {
    const owner = await newClient();
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, { ...job(plain.id), area: 'Cape Town' });
    const pending = await apply(saved.id, plain.id);
    const other = await apply(saved.id, plain.id);
    expect((await repo.applicants(owner, saved.id)).map((row) => row.application_id)).toEqual(
      expect.arrayContaining([pending.id, other.id]),
    );
    expect(await repo.setShortlisted(owner, pending.id, true)).toMatchObject({ shortlisted: true });
    expect(await repo.withdrawApplication(other.worker, pending.id)).toBe('not_found');
    expect(await repo.withdrawApplication(pending.worker, pending.id)).toMatchObject({ id: pending.id, status: 'withdrawn' });
    expect(await repo.withdrawApplication(pending.worker, pending.id)).toBe('not_pending');
    expect((await repo.applicants(owner, saved.id)).map((row) => row.application_id)).toEqual([other.id]);
    expect(await repo.detail(owner, saved.id)).toMatchObject({ applicant_count: 1 });
    expect(await repo.cancelOwn(owner, saved.id)).toMatchObject({ status: 'cancelled' });
    expect(await db.asUser(pending.worker, (tx) => tx.query('select id from jobs where id = $1', [saved.id])))
      .toMatchObject({ rowCount: 0 });
    expect(await repo.listApplications(pending.worker)).toEqual([{
      id: pending.id, status: 'withdrawn', created_at: expect.any(String), note: null,
      job: { id: saved.id, title: saved.title, starts_at: saved.starts_at, area: saved.area },
    }]);
    expect((await repo.listApplications(other.worker)).map((row) => row.id)).toEqual([other.id]);
    expect(await repo.listApplications(owner)).toEqual([]);
  });

  jobTest('lists active categories and finds one by id', async ({ fixture: { newClient, categories, repo } }) => {
    const me = await newClient();
    const { plain, review } = await categories(me);
    expect(plain && review).toBeTruthy();
    expect(await repo.findCategory(me, plain.id)).toEqual(plain);
    expect(await repo.findCategory(me, '00000000-0000-4000-8000-00000000dead')).toBeNull();
  });

  test('lists and finds categories with only active requirement names in order', async () => {
    const { client, newClient, repo } = jobFixture();
    const [required, plain] = [randomUUID(), randomUUID()];
    await client.connect();
    try {
      await client.query('begin');
      await client.query(
        'insert into public.categories (id, name) values ($1::uuid, $1::uuid::text), ($2::uuid, $2::uuid::text)',
        [required, plain],
      );
      await client.query(
        `insert into public.category_requirements (category_id, name, is_active)
         values ($1, 'Safety certificate', true), ($1, 'Old certificate', false), ($1, 'First aid', true)`,
        [required],
      );
      const me = await newClient();
      const categories = await repo.listCategories(me);
      for (const [id, requirements] of [[required, ['First aid', 'Safety certificate']], [plain, []]] as const) {
        expect(categories.find((category) => category.id === id)?.requirements).toEqual(requirements);
        expect((await repo.findCategory(me, id))?.requirements).toEqual(requirements);
      }
    } finally {
      await client.end();
    }
  });

  jobTest('create saves the job for the signed-in client and returns it with the place as lat and lng', async ({ fixture: { client, newClient, categories, repo } }) => {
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
    const stored = await client.query('select client_id, accepting_applications, country from jobs where id = $1', [saved.id]);
    expect(stored.rows[0]).toEqual({ client_id: me, accepting_applications: true, country: 'ZA' });
  });

  jobTest('a category that needs review takes in_review, and the policy refuses open', async ({ fixture: { newClient, categories, repo } }) => {
    const me = await newClient();
    const { review } = await categories(me);
    expect((await repo.create(me, job(review.id, 'in_review'))).status).toBe('in_review');
    await expect(repo.create(me, job(review.id, 'open'))).rejects.toMatchObject({ code: '42501' });
  });

  jobTest('the insert policy refuses a job in another client name and one from a user who is not a client', async ({ fixture: { newClient, users, phone, categories, rawInsert } }) => {
    const me = await newClient();
    const other = await newClient();
    const worker = (await users.findOrCreateByPhone(phone())).id;
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(me);
    await expect(rawInsert(other, me, plain.id)).rejects.toMatchObject({ code: '42501' });
    await expect(rawInsert(worker, worker, plain.id)).rejects.toMatchObject({ code: '42501' });
  });

  jobTest('one client cannot read or change another client job', async ({ fixture: { client, newClient, categories, repo, db } }) => {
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
    const title = await client.query('select title from jobs where id = $1', [held.id]);
    expect(title.rows[0]).toEqual({ title: 'Set out tables' });
  });

  jobTest('FR-10 joins the applicant card for the job owner using the offering the worker applied with', async ({ fixture: { client, newClient, users, phone, categories, repo, db, apply, verifyWorkerAddress } }) => {
    const owner = await newClient();
    const other = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    await users.updateDetails(worker, { firstName: 'Sam', surname: 'Test', dateOfBirth: '2000-01-01' });
    await verifyWorkerAddress(worker);
    const photoPath = `profile-photos/${worker}/example.jpg`;
    expect(await users.updatePhotoPath(worker, photoPath)).toBe(true);
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    const point = { ...saved.location, now: Date.now() };
    const { rows: [offering] } = await client.query<{ id: string }>(
      `insert into offerings (worker_id, category_id, base_location, rate_cents, jobs_completed, rating_avg)
       values ($1, $2, 'SRID=4326;POINT(18 -33)', 12000, 3, 4.75) returning id`, [worker, plain.id],
    );
    const preview = { rate_cents: 12000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.75 };
    expect(await repo.findOpen(worker, saved.id, point)).toMatchObject({ applied: false, my_offering: preview });
    const result = await repo.apply(worker, saved.id, 'I can help.');
    expect(result).toMatchObject({ id: expect.any(String), job_id: saved.id, status: 'pending', note: 'I can help.' });
    if (typeof result === 'string' || 'kind' in result) throw new Error(JSON.stringify(result));
    await apply(saved.id, plain.id, true);
    const [card] = await repo.applicants(owner, saved.id);
    const { match, ...rest } = card!;
    expect(rest).toEqual({
      application_id: result.id, status: 'pending', shortlisted: false, note: 'I can help.', applied_at: result.created_at,
      worker: { id: worker, first_name: 'Sam', id_verified: false, photo_path: photoPath }, offering: preview,
      category_name: plain.name,
    });
    // The offering sits at (-33, 18) and the job at (-33.92, 18.42): about 110 km apart.
    expect(match.distanceKm).toBeGreaterThan(105);
    expect(match.distanceKm).toBeLessThan(115);
    expect(match).toMatchObject({
      sameCategory: true, maxDistanceKm: 25, jobsCompleted: 3, ratingAvg: 4.75, cancellations: 0,
      jobStartsAt: new Date(saved.starts_at), availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    });
    // Average of the active rated offerings in the category, which includes this one.
    expect(match.categoryAverageRating).toBeGreaterThanOrEqual(1);
    expect(match.categoryAverageRating).toBeLessThanOrEqual(5);
    expect(await repo.applicants(other, saved.id)).toEqual([]);
    expect(await repo.apply(worker, saved.id, null)).toBe('already_applied');
    const stored = await db.asUser(worker, (tx) => tx.query(
      'select worker_id, offering_id, status from applications where job_id = $1', [saved.id],
    ));
    expect(stored.rows).toEqual([{ worker_id: worker, offering_id: offering!.id, status: 'pending' }]);
    expect(await repo.findOpen(worker, saved.id, point)).toMatchObject({ applied: true, my_offering: preview });
  });

  jobTest('stores the shortlist for the owning client and refuses another client under RLS', async ({
    fixture: { newClient, categories, repo, apply, db },
  }) => {
    const owner = await newClient();
    const other = await newClient();
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    const { id } = await apply(saved.id, plain.id);
    expect(await repo.findApplicationOwner(owner, id)).toEqual({ client_id: owner });
    expect(await repo.findApplicationOwner(other, id)).toBeNull();
    expect(await repo.setShortlisted(owner, id, true)).toEqual({ id, shortlisted: true });
    expect(await repo.setShortlisted(other, id, false)).toBe('not_found');
    expect(await repo.applicants(owner, saved.id)).toMatchObject([{ application_id: id, shortlisted: true }]);
    expect(await repo.setShortlisted(owner, id, false)).toEqual({ id, shortlisted: false });
    expect(await repo.applicants(owner, saved.id)).toMatchObject([{ shortlisted: false }]);
    await db.asUser(owner, (tx) => tx.query("update applications set status = 'rejected' where id = $1", [id]));
    expect(await repo.setShortlisted(owner, id, true)).toBe('application_not_pending');
  });

  jobTest('rejects as the owning client and exposes the outcome to the worker under RLS', async ({
    fixture: { newClient, categories, repo, apply },
  }) => {
    const owner = await newClient();
    const other = await newClient();
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    const { id } = await apply(saved.id, plain.id);
    await repo.setShortlisted(owner, id, true);
    expect(await repo.rejectApplication(other, id)).toBe('not_found');
    expect(await repo.rejectApplication(owner, id)).toEqual({ id, status: 'rejected' });
    expect(await repo.rejectApplication(owner, id)).toEqual({ id, status: 'rejected' });
    expect(await repo.applicants(owner, saved.id)).toMatchObject([{ status: 'rejected', shortlisted: false }]);
    const withdrawn = await apply(saved.id, plain.id, true);
    expect(await repo.rejectApplication(owner, withdrawn.id)).toBe('application_not_pending');
  });

  jobTest('refuses applications without an offering or when the job is paused, past or closed', async ({
    fixture: { newClient, users, phone, categories, repo, db, verifyWorkerAddress },
  }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    const open = await repo.create(owner, job(plain.id));
    const point = { ...open.location, now: Date.now() };
    expect(await repo.findOpen(worker, open.id, point)).toMatchObject({ applied: false, my_offering: null });
    await verifyWorkerAddress(worker);
    expect(await repo.apply(worker, open.id, null)).toBe('offering_missing');

    await db.asUser(worker, (tx) => tx.query(
      "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)')",
      [worker, plain.id],
    ));
    const paused = await repo.create(owner, job(plain.id));
    await db.asUser(owner, (tx) => tx.query('update jobs set accepting_applications = false where id = $1', [paused.id]));
    expect(await repo.apply(worker, paused.id, null)).toBe('applications_closed');
    const past = await repo.create(owner, { ...job(plain.id), starts_at: '2020-01-01T08:00:00Z' });
    expect(await repo.apply(worker, past.id, null)).toBe('job_not_open');

    await repo.cancelOwn(owner, open.id);
    // Row-level security hides closed jobs from workers.
    expect(await repo.apply(worker, open.id, null)).toBe('not_found');
  });

  jobTest('lists own jobs and counts non-withdrawn applications under the job owner policy', async ({ fixture: { newClient, categories, repo, apply } }) => {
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

  jobTest('even an awaiting-payment booking bars an otherwise editable and cancellable job', async ({ fixture: { newClient, categories, repo, apply, book } }) => {
    const me = await newClient();
    const { plain } = await categories(me);
    const saved = await repo.create(me, job(plain.id));
    const applicant = await apply(saved.id, plain.id);
    await book(saved, me, applicant);
    expect(await repo.detail(me, saved.id)).toMatchObject({ has_booking: true });
    expect(await repo.updateOwn(me, saved.id, { title: 'Move chairs' })).toBe('job_not_open');
    expect(await repo.cancelOwn(me, saved.id)).toBe('job_not_open');
  });

  test('an ended booking unlocks the job until the next hire', async () => {
    const { client, newClient, createCategories, categories, repo, apply, book } = jobFixture();
    try {
      await client.connect();
      await client.query('begin');
      await createCategories();
      const me = await newClient();
      const { plain } = await categories(me);
      const saved = await repo.create(me, job(plain.id));
      const applicant = await apply(saved.id, plain.id);
      const expire = async (id: string) => {
        // The expiry sweep runs with database owner privileges, so use that role for this update.
        const result = await client.query("update bookings set status = 'cancelled' where id = $1 and status = 'awaiting_payment'", [id]);
        expect(result.rowCount).toBe(1);
      };

      await expire(await book(saved, me, applicant));
      expect(await repo.detail(me, saved.id)).toMatchObject({ has_booking: false });
      const input = { title: 'Move chairs', price_cents: 30000, starts_at: '2030-01-01T09:00:00.000Z' };
      expect(await repo.updateOwn(me, saved.id, input)).toMatchObject(input);

      const second = await book({ ...saved, ...input }, me, applicant);
      expect(await repo.detail(me, saved.id)).toMatchObject({ has_booking: true });
      expect(await repo.updateOwn(me, saved.id, { title: 'Move benches' })).toBe('job_not_open');
      expect(await repo.cancelOwn(me, saved.id)).toBe('job_not_open');

      await expire(second);
      expect(await repo.cancelOwn(me, saved.id)).toMatchObject({ status: 'cancelled' });
      expect(await repo.findOpen(applicant.worker, saved.id, { ...saved.location, now: Date.now() })).toBeNull();
      expect(await repo.apply(applicant.worker, saved.id, null)).toBe('not_found');
    } finally {
      await client.end();
    }
  });

  jobTest('browses future open jobs by urgency and distance, with literal search and keyset paging', async ({ fixture: { newClient, users, categories, repo } }) => {
    const me = await newClient();
    await users.updateTypes(me, ['client', 'worker']);
    const other = await newClient();
    const { plain, review } = await categories(me);
    const service = new JobService(repo);
    const now = Date.parse('2026-12-08T10:00:00Z');
    const query = new URLSearchParams({ lat: '-33.92', lng: '18.42', q: 'browsefixture' });
    const browse = (params = query) => {
      const parsed = parseOpenJobsQuery(params, now);
      if ('field' in parsed) throw new Error(parsed.field);
      return service.browse(me, parsed.input);
    };
    const base = { ...job(plain.id), title: 'BrowseFixture move crates', starts_at: '2026-12-08T12:00:00Z' };
    // Public points (-33.93, 18.42) and (-33.94, 18.42): 1.1 and 2.2 km from the search point.
    const near = await repo.create(other, { ...base, title: 'BrowseFixture 100% set up', area: 'Gardens', location: { lat: -33.9288, lng: 18.4212 } });
    const far = await repo.create(other, {
      ...base, title: 'Pack chairs', description: 'BrowseFixture finish 50% early', price_cents: 15000, location: { lat: -33.9388, lng: 18.4212 },
    });
    const tie = await repo.create(other, { ...base, location: near.location });
    const later = await repo.create(other, { ...base, starts_at: '2026-12-09T10:00:00.001Z' });
    await repo.create(me, base);
    await repo.create(other, { ...base, starts_at: '2026-12-08T09:59:59Z' });
    await repo.create(other, { ...base, category_id: review.id, status: 'in_review' });
    const cancelled = await repo.create(other, base);
    expect(await repo.cancelOwn(other, cancelled.id)).toMatchObject({ status: 'cancelled' });

    const expected = [...[near.id, tie.id].sort(), far.id, later.id];
    const all = await browse();
    expect(all.jobs.map(({ id }) => id)).toEqual(expected);
    expect(all.jobs.map(({ urgent, distance_m }) => ({ urgent, distance_m }))).toEqual([
      { urgent: true, distance_m: 1000 }, { urgent: true, distance_m: 1000 },
      { urgent: true, distance_m: 2000 }, { urgent: false, distance_m: 0 },
    ]);

    const literal = new URLSearchParams(query);
    literal.set('q', '  %  ');
    const matching = (await browse(literal)).jobs.map(({ id }) => id);
    expect(matching).toContain(near.id);
    expect(matching).toContain(far.id);
    expect(matching).not.toContain(tie.id);

    for (const [filters, ids] of [
      [{ category_id: review.id }, []],
      [{ category_id: plain.id }, expected],
      [{ max_distance_km: '1' }, expected.filter((id) => id !== far.id)],
      [{ starts_after: later.starts_at }, [later.id]],
      [{ starts_before: later.starts_at }, expected.slice(0, -1)],
      [{ min_price_cents: '25000' }, expected.filter((id) => id !== far.id)],
    ] as const) {
      const filtered = new URLSearchParams({ ...Object.fromEntries(query), ...filters });
      expect((await browse(filtered)).jobs.map(({ id }) => id)).toEqual(ids);
    }

    expect(await service.openDetail(me, near.id, { lat: -33.92, lng: 18.42, now })).toMatchObject({
      area: 'Gardens', distance_m: 1000, client_rating: null,
    });
    expect(await service.openDetail(me, cancelled.id, { lat: -33.92, lng: 18.42, now })).toBeNull();

    const page = new URLSearchParams({
      ...Object.fromEntries(query), category_id: plain.id, max_distance_km: '1',
      starts_before: later.starts_at, min_price_cents: '25000', limit: '1',
    });
    const filteredExpected = expected.slice(0, 2);
    for (const id of filteredExpected) {
      const { jobs, next_cursor } = await browse(page);
      expect(jobs.map((row) => row.id)).toEqual([id]);
      if (id === filteredExpected.at(-1)) expect(next_cursor).toBeNull();
      else {
        expect(next_cursor).toEqual(expect.any(String));
        page.set('cursor', next_cursor!);
      }
    }
  });
  jobTest('applying requires a linked phone in Postgres', async ({ fixture: { client, newClient, users, phone, repo, categories } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByEmail(`${randomUUID()}@example.net`);
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    await client.query(
      "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)')",
      [worker, plain.id],
    );
    expect(await repo.apply(worker, saved.id, null)).toBe('phone_required');
    expect(await users.confirmPhone(worker, phone())).toBe('verified');
    expect(await repo.apply(worker, saved.id, null)).toMatchObject({ status: 'pending' });
  });

  jobTest('a suspended client’s jobs disappear until restoration, and applications stay pending', async ({
    fixture: { client, newClient, users, phone, categories, repo, db, apply },
  }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    const upcoming = await repo.create(owner, job(plain.id));
    const expiring = await repo.create(owner, { ...job(plain.id), starts_at: '2029-12-31T08:00:00.000Z' });
    const applied = await repo.create(owner, job(plain.id));
    const earlier = await apply(applied.id, plain.id);
    await db.asUser(worker, (tx) => tx.query(
      "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18.42 -33.92)')",
      [worker, plain.id],
    ));
    const before = Date.parse('2029-12-30T00:00:00Z');
    const after = Date.parse('2030-01-01T00:00:00Z');
    const query = (now: number) => ({ ...upcoming.location, now, q: '', cursor: null, limit: 20 });
    const service = new JobService(repo);
    const setSuspended = (suspended: boolean) => client.query(
      'update users set suspended_at = case when $2 then now() end where id = $1', [owner, suspended],
    );

    expect((await repo.listOpen(worker, query(before))).map(({ id }) => id)).toEqual(expect.arrayContaining([upcoming.id, expiring.id]));
    expect((await service.recommend(worker, before)).jobs.map(({ id }) => id)).toEqual(expect.arrayContaining([upcoming.id, expiring.id]));
    await setSuspended(true);
    const hidden = [upcoming.id, expiring.id, applied.id];
    expect((await repo.listOpen(worker, query(before))).some(({ id }) => hidden.includes(id))).toBe(false);
    expect((await service.recommend(worker, before)).jobs.some(({ id }) => hidden.includes(id))).toBe(false);
    expect(await repo.findOpen(worker, upcoming.id, query(before))).toBeNull();
    expect(await repo.draftFacts(worker, upcoming.id)).toBe('not_found');
    expect(await repo.apply(worker, upcoming.id, null)).toBe('not_found');

    await setSuspended(false);
    const visible = (await repo.listOpen(worker, query(after))).map(({ id }) => id);
    expect(visible).toContain(upcoming.id);
    expect(visible).not.toContain(expiring.id);
    expect((await service.recommend(worker, after)).jobs.map(({ id }) => id)).toContain(upcoming.id);
    expect(await repo.findOpen(worker, upcoming.id, query(after))).toMatchObject({ id: upcoming.id });
    expect(await repo.listApplications(earlier.worker)).toMatchObject([{ id: earlier.id, status: 'pending' }]);
  });

  jobTest('draftFacts reads the facts and writes nothing, and refuses the same cases as apply', async ({ fixture: { client, newClient, users, phone, repo, db, categories, verifyWorkerAddress } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    const count = () => db.asUser(worker, (tx) =>
      tx.query<{ n: string }>('select count(*) as n from applications where job_id = $1 and worker_id = $2', [saved.id, worker])).then(({ rows }) => Number(rows[0]!.n));
    expect(await repo.draftFacts(worker, saved.id)).toBe('offering_missing');
    expect(await repo.draftFacts(owner, saved.id)).toBe('not_found');
    expect(await repo.draftFacts(worker, randomUUID())).toBe('not_found');
    await client.query(
      `insert into offerings (worker_id, category_id, base_location, jobs_completed, rating_avg)
       values ($1, $2, 'SRID=4326;POINT(18 -33)', 3, 4.75)`, [worker, plain.id],
    );
    expect(await repo.draftFacts(worker, saved.id)).toEqual({
      title: 'Set out tables', category_name: plain.name, jobs_completed: 3, rating_avg: 4.75,
    });
    expect(await count()).toBe(0);
    await verifyWorkerAddress(worker);
    expect(await repo.apply(worker, saved.id, null)).toMatchObject({ status: 'pending' });
    expect(await repo.draftFacts(worker, saved.id)).toBe('already_applied');
    expect(await count()).toBe(1);
  });

  jobTest('names a requirement that arrives between the check and the insert', async ({ fixture: { client, newClient, users, phone, repo, db, categories, verifyWorkerAddress } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    await verifyWorkerAddress(worker);
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    await db.asUser(worker, (tx) => tx.query(
      "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)')",
      [worker, plain.id],
    ));
    await client.query(
      "insert into public.category_requirements (category_id, name) values ($1, 'Safety certificate'), ($1, 'First aid')",
      [plain.id],
    );
    // The first look at the requirements finds none, as if they were added just after it.
    let checked = false;
    const racing: Db = {
      ...db,
      asUser: (userId, fn) => db.asUser(userId, (tx) => fn({
        query: ((sql: string, values?: unknown[]) => {
          if (checked || !sql.includes('from public.category_requirements r')) return tx.query(sql, values);
          checked = true;
          return Promise.resolve({ rows: [], rowCount: 0 });
        }) as Tx['query'],
      })),
    };
    const sink = vi.fn(async () => {});

    expect(await new PostgresJobRepository(racing, sink).apply(worker, saved.id, null))
      .toEqual({ kind: 'requirement_missing', names: ['First aid', 'Safety certificate'] });
    expect(checked).toBe(true);
    expect((await db.asUser(worker, (tx) => tx.query('select id from applications where job_id = $1', [saved.id]))).rowCount).toBe(0);
    expect(sink).not.toHaveBeenCalled();
  });

  // Exact places off the grid of 0.01 degrees. P1 and P2 are 700 m apart in the cell of (-33.92, 18.42).
  const P1 = { lat: -33.9178, lng: 18.4172 };
  const P2 = { lat: -33.9222, lng: 18.4228 };
  const P3 = { lat: -33.9478, lng: 18.4212 }; // the cell of (-33.95, 18.42)

  jobTest('two places of a job in one cell give a searching worker the same answers', async ({ fixture: { client, newClient, users, phone, categories, repo, db } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    await db.asUser(worker, (tx) => tx.query(
      "insert into offerings (worker_id, category_id, base_location, max_distance_km) values ($1, $2, 'SRID=4326;POINT(18.42 -33.92)', 100)",
      [worker, plain.id],
    ));
    const saved = await repo.create(owner, { ...job(plain.id), location: P1 });
    const now = Date.parse('2029-12-01T00:00:00Z');
    const searches = [
      { lat: -33.859, lng: 18.4213 }, { lat: -33.9204, lng: 18.4839 }, { lat: -33.9843, lng: 18.3611 },
      { lat: -33.9521, lng: 18.4607 }, { lat: -33.9173, lng: 18.4187 },
    ];
    const answers = async () => {
      const all = [];
      for (const point of searches) {
        const query = { ...point, now, q: '', cursor: null, limit: 20, category_id: plain.id };
        await client.query('update offerings set base_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography where worker_id = $1',
          [worker, point.lng, point.lat]);
        all.push({
          browsed: await repo.listOpen(worker, query),
          within: await repo.listOpen(worker, { ...query, max_distance_km: 6 }),
          opened: await repo.findOpen(worker, saved.id, { ...point, now }),
          recommended: await repo.listRecommendationCandidates(worker, now),
        });
      }
      return all;
    };
    const distances = (all: Awaited<ReturnType<typeof answers>>) => all.map(({ browsed, within, opened, recommended }) =>
      [browsed[0]?.distance_m, within.length, opened?.distance_m, recommended[0]?.job.distance_m]);

    const first = await answers();
    expect(distances(first)).toEqual([[7000, 0, 7000, 7000], [6000, 1, 6000, 6000], [9000, 0, 9000, 9000], [5000, 1, 5000, 5000], [0, 1, 0, 0]]);
    await repo.updateOwn(owner, saved.id, { location: P2 });
    expect(await answers()).toEqual(first);
    await repo.updateOwn(owner, saved.id, { location: P3 });
    expect(distances(await answers())).toEqual(
      [[10000, 0, 10000, 10000], [7000, 0, 7000, 7000], [7000, 0, 7000, 7000], [4000, 1, 4000, 4000], [4000, 1, 4000, 4000]],
    );
  });

  jobTest('two bases of a worker in one cell give the client the same applicant list', async ({ fixture: { client, newClient, users, phone, categories, repo } }) => {
    const owner = await newClient();
    const { plain } = await categories(owner);
    const saved = await repo.create(owner, job(plain.id));
    const applicant = async (base: { lat: number; lng: number }) => {
      const { id: worker } = await users.findOrCreateByPhone(phone());
      await users.updateTypes(worker, ['worker']);
      const { rows: [offering] } = await client.query<{ id: string }>(
        `insert into offerings (worker_id, category_id, base_location, max_distance_km, jobs_completed)
         values ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 25, 1) returning id`,
        [worker, plain.id, base.lng, base.lat],
      );
      const { rows: [application] } = await client.query<{ id: string }>(
        'insert into applications (job_id, offering_id, worker_id) values ($1, $2, $3) returning id', [saved.id, offering!.id, worker],
      );
      return { offering: offering!.id, application: application!.id };
    };
    const moving = await applicant({ lat: -33.8178, lng: 18.4172 });
    await applicant({ lat: -33.8693, lng: 18.4301 });
    const places = [
      { lat: -33.9204, lng: 18.4213 }, { lat: -33.8712, lng: 18.4809 }, { lat: -33.8183, lng: 18.4187 },
      { lat: -33.7621, lng: 18.3611 }, { lat: -33.8312, lng: 18.4607 },
    ];
    const lists = async (base: { lat: number; lng: number }) => {
      await client.query('update offerings set base_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography where id = $1',
        [moving.offering, base.lng, base.lat]);
      const all = [];
      for (const location of places) {
        await repo.updateOwn(owner, saved.id, { location });
        const ranked = rankApplicants(await repo.applicants(owner, saved.id));
        const facts: unknown[] = [];
        const ai = { applicantReasons: async (input: unknown) => (facts.push(input), {}) } as unknown as AiAdapter;
        all.push({
          ranked: ranked.map(({ application_id, match }) => ({ application_id, distanceKm: match.distanceKm })),
          reasons: await new JobService(repo, ai).applicantReasons(owner, ranked),
          facts,
        });
      }
      return all;
    };

    const first = await lists({ lat: -33.8178, lng: 18.4172 });
    expect(await lists({ lat: -33.8222, lng: 18.4228 })).toEqual(first);
    for (const { facts } of first) expect(facts).toHaveLength(1);
    // From the worker's public base, (-33.82, 18.42), to the client's exact job, worked out with PostGIS beforehand.
    // Between two public points it would be 11.09, 7.85, 0.00, 8.67 and 3.87 km.
    expect(first.map(({ ranked, reasons, facts }) => {
      const at = ranked.findIndex(({ application_id }) => application_id === moving.application);
      const [told] = facts as { applicants: { id: string; distance_m: number }[] }[];
      return [ranked[at]?.distanceKm?.toFixed(2), reasons[at], told?.applicants.find(({ id }) => id === moving.application)?.distance_m];
    })).toEqual([['11.14', 11000], ['8.00', 8000], ['0.22', 0], ['8.43', 8000], ['3.97', 4000]].map(([km, distance_m]) =>
      [km, { source: 'rules', code: 'close_by', params: { distance_m } }, distance_m]));
    const other = await lists({ lat: -33.8478, lng: 18.4212 });
    expect(other.map(({ ranked }) => ranked)).not.toEqual(first.map(({ ranked }) => ranked));
  });

  jobTest('the filter compares the rounded distance, the range of a worker the unrounded one', async ({ fixture: { client, newClient, users, phone, categories, repo, db } }) => {
    const owner = await newClient();
    const { id: worker } = await users.findOrCreateByPhone(phone());
    await users.updateTypes(worker, ['worker']);
    const { plain } = await categories(owner);
    // 5.3 km from the public point of the job, (-31, 24).
    const point = { lat: -30.9522, lng: 24 };
    await db.asUser(worker, (tx) => tx.query(
      "insert into offerings (worker_id, category_id, base_location, max_distance_km) values ($1, $2, 'SRID=4326;POINT(24 -30.9522)', 5)",
      [worker, plain.id],
    ));
    const saved = await repo.create(owner, { ...job(plain.id), location: { lat: -31.0022, lng: 24.0028 } });
    const now = Date.parse('2029-12-01T00:00:00Z');
    const browsed = await repo.listOpen(worker, { ...point, now, q: '', cursor: null, limit: 20, category_id: plain.id, max_distance_km: 5 });
    expect(browsed).toMatchObject([{ id: saved.id, distance_m: 5000 }]);
    const recommended = async () => (await new JobService(repo).recommend(worker, now)).jobs.map(({ id }) => id);
    expect(await recommended()).toEqual([]);
    await client.query('update offerings set max_distance_km = 6 where worker_id = $1', [worker]);
    expect(await recommended()).toEqual([saved.id]);
  });

  jobTest('the client keeps reading the exact place and address of their own job', async ({ fixture: { newClient, categories, repo } }) => {
    const me = await newClient();
    const { plain } = await categories(me);
    const posted = { ...job(plain.id), location: P1, area: 'Gardens' };
    let expected: Partial<Job> = posted;
    const saved = await repo.create(me, posted);
    expect(saved).toMatchObject(expected);
    for (const change of [
      { title: 'Move chairs' }, { price_cents: 30000 }, { address: '14 Side Road' }, { location: P2 }, { area: null },
    ]) {
      expected = { ...expected, ...change };
      expect(await repo.updateOwn(me, saved.id, change)).toMatchObject(expected);
      expect(await repo.detail(me, saved.id)).toMatchObject(expected);
    }
    expect(await repo.updateOwn(me, saved.id, { title: 'Meet at 14 Side Road' })).toEqual({ kind: 'address_in_text', field: 'title' });
    expected = { ...expected, status: 'cancelled' };
    expect(await repo.cancelOwn(me, saved.id)).toMatchObject(expected);
    expect(await repo.detail(me, saved.id)).toMatchObject(expected);
  });

  jobTest('pages stay complete when many jobs share a whole kilometre', async ({ fixture: { newClient, categories, repo } }) => {
    const me = await newClient();
    const other = await newClient();
    const { plain } = await categories(me);
    const ids = [];
    for (const location of [P1, P2, P1, P2, P1, P3, P3, P2]) {
      ids.push((await repo.create(other, { ...job(plain.id), location })).id);
    }
    const service = new JobService(repo);
    const point = { lat: -33.859, lng: 18.4213, now: Date.parse('2029-12-01T00:00:00Z') };
    const seen = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const params = new URLSearchParams({ lat: String(point.lat), lng: String(point.lng), category_id: plain.id, limit: '3' });
      if (cursor) params.set('cursor', cursor);
      const parsed = parseOpenJobsQuery(params, point.now);
      if ('field' in parsed) throw new Error(parsed.field);
      const page = await service.browse(me, parsed.input);
      seen.push(...page.jobs);
      cursor = page.next_cursor;
      pages += 1;
    } while (cursor && pages < 9);
    expect(pages).toBe(3);
    expect(seen.map(({ id }) => id).sort()).toEqual(ids.sort());
    expect(seen.map(({ distance_m }) => distance_m)).toEqual([7000, 7000, 7000, 7000, 7000, 7000, 10000, 10000]);
  });
});

const url = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

test.skipIf(!url || !ownerUrl || !systemUrl)('two edits at the same time cannot leave a job that repeats its address', async () => {
  const owner = new Client({ connectionString: ownerUrl });
  const system = createSystemDb(systemUrl!);
  const db = createDb(url!, system);
  const jobs = new PostgresJobRepository(db);
  const client = randomUUID();
  const id = randomUUID();
  try {
    await owner.connect();
    await owner.query(
      `insert into public.users (id, phone, first_name, surname, date_of_birth, is_client)
       values ($1::uuid, 'test:' || $1::text, 'Ari', 'Fixture', '1990-01-01', true)`, [client],
    );
    await owner.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       select $1, $2, id, 'Set out tables', 'Twenty tables.', '2030-01-01T08:00:00Z',
              'SRID=4326;POINT(18.42 -33.92)', '1 Fictional Road', 25000, 'open'
         from public.categories where is_active and not needs_review limit 1`, [id, client],
    );
    const results = await Promise.all([
      jobs.updateOwn(client, id, { title: 'Meet at 14 Side Road' }),
      jobs.updateOwn(client, id, { address: '14 Side Road' }),
    ]);
    const { rows: [saved] } = await owner.query<{ title: string; address: string }>(
      'select title, address from public.jobs where id = $1', [id],
    );
    // Either edit may come first. The other one is refused, and only the first is saved.
    const refused = { kind: 'address_in_text', field: 'title' };
    const [first, title, address] = saved!.address === '14 Side Road'
      ? [1, 'Set out tables', '14 Side Road'] as const
      : [0, 'Meet at 14 Side Road', '1 Fictional Road'] as const;
    expect(saved).toEqual({ title, address });
    expect(results[first]).toMatchObject({ id, title, address });
    expect(results[1 - first]).toEqual(refused);
  } finally {
    try {
      await owner.query('delete from public.jobs where id = $1', [id]);
      await owner.query('delete from public.users where id = $1', [client]);
    } finally {
      await Promise.all([owner.end(), db.end(), system.end()]);
    }
  }
});

test.skipIf(!url || !ownerUrl || !systemUrl)('two workers in the same moment cannot both take the last place', async () => {
  const owner = new Client({ connectionString: ownerUrl });
  const system = createSystemDb(systemUrl!);
  const db = createDb(url!, system);
  const client = randomUUID();
  const category = randomUUID();
  const id = randomUUID();
  const workers = [randomUUID(), randomUUID()];
  let atInsert = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  const racing: Db = {
    ...db,
    asUser: (userId, fn) => db.asUser(userId, (tx) => fn({
      query: ((sql: string, values?: unknown[]) => {
        if (!sql.includes('insert into public.applications')) return tx.query(sql, values);
        atInsert += 1;
        if (atInsert === workers.length) release();
        return ready.then(() => tx.query(sql, values));
      }) as Tx['query'],
    })),
  };
  const jobs = new PostgresJobRepository(racing);
  try {
    await owner.connect();
    await owner.query(
      `insert into public.users (id, phone, first_name, surname, date_of_birth, is_client)
       values ($1::uuid, 'test:' || $1::text, 'Ari', 'Fixture', '1990-01-01', true)`, [client],
    );
    await owner.query('insert into public.categories (id, name, needs_review) values ($1, $2, false)', [category, category]);
    await owner.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status,
                                workers_needed, applicant_cap)
       values ($1, $2, $3, 'Set out tables', 'Twenty tables.', '2030-01-01T08:00:00Z',
               'SRID=4326;POINT(18.42 -33.92)', '1 Fictional Road', 25000, 'open', 1, 1)`, [id, client, category],
    );
    for (const worker of workers) {
      await owner.query(
        `insert into public.users (id, phone, first_name, surname, date_of_birth, is_worker, email, email_verified_at)
         values ($1::uuid, 'test:' || $1::text, 'Sam', 'Fixture', '1990-01-01', true, $1::text || '@example.net', now())`, [worker],
      );
      await owner.query(
        "insert into public.offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18.42 -33.92)')",
        [worker, category],
      );
    }
    // Release the other insert if an application returns early, so the test can report the failure.
    const results = await Promise.all(workers.map((worker) => jobs.apply(worker, id, null).finally(release)));
    expect(atInsert).toBe(2);
    expect(results.filter((result) => result === 'applications_closed')).toHaveLength(1);
    const { rows } = await owner.query('select status from public.applications where job_id = $1', [id]);
    expect(rows).toEqual([{ status: 'pending' }]);
  } finally {
    try {
      await owner.query('delete from public.notifications where user_id = $1', [client]);
      await owner.query('delete from public.jobs where id = $1', [id]);
      await owner.query('delete from public.offerings where category_id = $1', [category]);
      await owner.query('delete from public.users where id = any($1::uuid[])', [[client, ...workers]]);
      await owner.query('delete from public.categories where id = $1', [category]);
    } finally {
      await Promise.all([owner.end(), db.end(), system.end()]);
    }
  }
});
