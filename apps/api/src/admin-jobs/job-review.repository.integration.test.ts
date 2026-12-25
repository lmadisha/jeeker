import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { feeCents } from '@jeeker/shared';
import { Client } from 'pg';
import { expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createDb, type Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { createApiServer } from '../server';
import { PostgresAdminJobRepository } from './job-review.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)('Postgres staff decisions release and remove jobs, close applications, audit and notify', async () => {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const moderator = randomUUID();
  const owner = randomUUID();
  const worker = randomUUID();
  const support = randomUUID();
  const held = randomUUID();
  const removed = randomUUID();
  const mine = randomUUID();
  const category = randomUUID();

  async function scoped<T>(userId: string, system: string, query: (tx: Client) => Promise<T>) {
    await client.query('savepoint request');
    try {
      await client.query('set local role jeeker_app');
      await client.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [userId, system]);
      const result = await query(client);
      await client.query('reset role');
      await client.query('release savepoint request');
      return result;
    } catch (error) {
      await client.query('rollback to savepoint request');
      await client.query('release savepoint request');
      throw error;
    }
  }
  const db: Db = {
    asUser: (actor, query) => scoped(actor, 'off', query),
    asSystem: (query) => scoped('', 'on', query),
  };
  const workers = new PostgresJobRepository(db);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ moderator: `test:${moderator}`, support: `test:${support}`, worker: `test:${worker}` }),
    users: new PostgresUserRepository(db),
    adminJobs: new PostgresAdminJobRepository(db), jobs: workers,
  });
  try {
    await client.query('begin');
    await client.query(`
      insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level)
      values ($1::uuid, 'test:' || $1::text, 'Moderator', 'Fixture', '1990-01-01', false, false, 'moderator'),
             ($2::uuid, 'test:' || $2::text, 'Ari', 'Fixture', '1990-01-01', true, false, null),
             ($3::uuid, 'test:' || $3::text, 'Worker', 'Fixture', '1990-01-01', false, true, null),
             ($4::uuid, 'test:' || $4::text, 'Support', 'Fixture', '1990-01-01', false, false, 'support')
    `, [moderator, owner, worker, support]);
    await client.query("insert into public.categories (id, name, needs_review) values ($1, 'Review fixture', true)", [category]);
    const insertJob = (id: string, clientId: string, title: string) => client.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, area, price_cents, status)
       values ($1, $2, $3, $4, 'Fixture', now() + interval '30 days', 'SRID=4326;POINT(18.42 -33.92)',
               '1 Private Road', 'Sea Point', 25000, 'in_review')`,
      [id, clientId, category, title],
    );
    await insertJob(held, owner, 'Held job');
    await insertJob(removed, owner, 'Removed job');
    await insertJob(mine, moderator, 'Own job');
    const expired = randomUUID();
    await insertJob(expired, owner, 'Expired job');
    await client.query("update public.jobs set starts_at = now() - interval '1 day' where id = $1", [expired]);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = (path: string, actor: string, body?: object) => fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json', ...(body ? { 'Idempotency-Key': randomUUID() } : {}) },
      body: body && JSON.stringify(body),
    });
    const listed = await (await call('/v1/admin/jobs/in-review', 'moderator')).json() as { jobs: { id: string; area: string }[] };
    expect(listed.jobs.map(({ id }) => id).sort()).toEqual([held, removed, expired].sort());
    expect(JSON.stringify(listed)).not.toContain('Private Road');
    expect((await call('/v1/admin/jobs/in-review', 'support')).status).toBe(403);

    const query = { q: 'Held', cursor: null, limit: 10, now: Date.now(), lat: -33.92, lng: 18.42 };
    expect(await workers.listOpen(worker, query)).toEqual([]);
    const release = await call(`/v1/admin/jobs/${held}/decision`, 'moderator', { decision: 'release' });
    expect(release.status).toBe(200);
    await expect(release.json()).resolves.toEqual({ job: { id: held, status: 'open' } });
    expect((await workers.listOpen(worker, query)).map(({ id }) => id)).toEqual([held]);
    // A retry on a new key by the same moderator succeeds without a second audit row; another outcome conflicts.
    expect((await call(`/v1/admin/jobs/${held}/decision`, 'moderator', { decision: 'release' })).status).toBe(200);
    expect((await call(`/v1/admin/jobs/${held}/decision`, 'moderator', { decision: 'remove', reason: 'Late' })).status).toBe(409);
    expect((await call(`/v1/admin/jobs/${mine}/decision`, 'moderator', { decision: 'release' })).status).toBe(403);
    await expect(new PostgresAdminJobRepository(db).decide(moderator, mine, { decision: 'release' })).resolves.toBe('forbidden');

    const late = await call(`/v1/admin/jobs/${expired}/decision`, 'moderator', { decision: 'release' });
    expect(late.status).toBe(409);
    await expect(late.json()).resolves.toMatchObject({ error: { code: 'job_expired' } });

    const gone = await call(`/v1/admin/jobs/${removed}/decision`, 'moderator', { decision: 'remove', reason: 'Not allowed' });
    expect(gone.status).toBe(200);
    expect((await call(`/v1/admin/jobs/${removed}/decision`, 'moderator', { decision: 'remove', reason: 'Not allowed' })).status).toBe(200);
    const { rows } = await client.query(
      'select actor_id, action, target_type, target_id, details from public.audit_log where target_type = $1 and target_id = any($2::uuid[]) order by action', ['job', [held, removed]],
    );
    expect(rows).toEqual([
      { actor_id: moderator, action: 'job.release', target_type: 'job', target_id: held, details: {} },
      { actor_id: moderator, action: 'job.remove', target_type: 'job', target_id: removed, details: { reason: 'Not allowed' } },
    ]);
    await client.query('update public.users set id_verified = true where id = $1', [worker]);
    const { rows: [offering] } = await client.query<{ id: string }>(
      "insert into public.offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18.42 -33.92)') returning id",
      [worker, category],
    );
    const { rows: [application] } = await client.query<{ id: string }>(
      'insert into public.applications (job_id, offering_id, worker_id, shortlisted) values ($1, $2, $3, true) returning id',
      [held, offering!.id, worker],
    );
    const openRemoval = await call(`/v1/admin/jobs/${held}/decision`, 'moderator', {
      decision: 'remove', reason: '  Removed after release  ', expectedStatus: 'open',
    });
    expect(openRemoval.status).toBe(200);
    await expect(openRemoval.json()).resolves.toEqual({ job: { id: held, status: 'cancelled' } });
    expect((await client.query(
      "select actor_id, details from public.audit_log where target_id = $1 and action = 'job.remove'", [held],
    )).rows).toEqual([{ actor_id: moderator, details: { reason: 'Removed after release' } }]);
    expect((await client.query(
      'select status, shortlisted from public.applications where id = $1', [application!.id],
    )).rows).toEqual([{ status: 'closed', shortlisted: false }]);
    expect(await workers.listApplications(worker)).toMatchObject([{ id: application!.id, status: 'closed' }]);
    expect(await workers.listOpen(worker, query)).toEqual([]);
    expect(await workers.findOpen(worker, held, query)).toBeNull();
    const apply = await call(`/v1/jobs/${held}/applications`, 'worker', {});
    expect(apply.status).toBe(404);
    await expect(apply.json()).resolves.toMatchObject({ error: { code: 'not_found' } });
    const detail = await call(`/v1/admin/jobs/${held}`, 'moderator');
    expect(detail.status).toBe(200);
    await expect(detail.json()).resolves.toMatchObject({ job: { id: held, status: 'cancelled', hasLiveBooking: false, priceCents: 25000 } });

    const notices = await db.asUser(owner, (tx) => tx.query("select kind, path, params from public.notifications where user_id = $1 order by kind, params->>'job_title'", [owner]));
    expect(notices.rows).toEqual([
      { kind: 'job_released', path: `/jobs/${held}`, params: { job_title: 'Held job' } },
      { kind: 'job_removed', path: `/jobs/${held}`, params: { job_title: 'Held job' } },
      { kind: 'job_removed', path: `/jobs/${removed}`, params: { job_title: 'Removed job' } },
    ]);
  } finally {
    server.close();
    await client.query('rollback').finally(() => client.end());
  }
});

test.skipIf(!appUrl || !ownerUrl)('removal waits for a hire and an application waits for cancellation', async () => {
  const owner = new Client({ connectionString: ownerUrl });
  const db = createDb(appUrl!);
  const adminJobs = new PostgresAdminJobRepository(db);
  const jobs = new PostgresJobRepository(db);
  const moderator = randomUUID();
  const client = randomUUID();
  const worker = randomUUID();
  const category = randomUUID();
  const hiringJob = randomUUID();
  const closingJob = randomUUID();
  const offering = randomUUID();
  const jobIds = [hiringJob, closingJob];
  let committed = false;

  async function commitWhileWaiting(result: Promise<unknown>) {
    // Observe a premature rejection and let the request finish after releasing the lock.
    const settled = Promise.allSettled([result]);
    try {
      await vi.waitFor(async () => {
        const { rows: [row] } = await owner.query<{ waiting: boolean }>(
          'select exists (select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))) as waiting',
        );
        expect(row?.waiting).toBe(true);
      }, { timeout: 2_000 });
      await owner.query('commit');
    } catch (error) {
      await owner.query('rollback');
      await settled;
      throw error;
    }
  }

  try {
    await owner.connect();
    await owner.query('begin');
    await owner.query(
      `insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level, email, email_verified_at)
       values ($1::uuid, 'test:' || $1::text, 'Mo', 'Fixture', '1990-01-01', false, false, 'moderator', null, null),
              ($2::uuid, 'test:' || $2::text, 'Ari', 'Fixture', '1990-01-01', true, false, null, null, null),
              ($3::uuid, 'test:' || $3::text, 'Sam', 'Fixture', '1990-01-01', false, true, null, $3::text || '@example.net', now())`,
      [moderator, client, worker],
    );
    await owner.query('insert into public.categories (id, name) values ($1, $2)', [category, `Removal test ${category}`]);
    await owner.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       select id, $2, $3, 'Removal test job', 'Fixture', now() + interval '1 day', 'SRID=4326;POINT(18.42 -33.92)',
              'Fixture', 25000, 'open'
       from unnest($1::uuid[]) as fixture(id)`,
      [jobIds, client, category],
    );
    await owner.query(
      "insert into public.offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')",
      [offering, worker, category],
    );
    await owner.query('insert into public.applications (job_id, worker_id, offering_id) values ($1, $2, $3)', [hiringJob, worker, offering]);
    await owner.query('commit');
    committed = true;

    await owner.query('begin');
    await owner.query('select id from public.jobs where id = $1 for update', [hiringJob]);
    await owner.query(
      `insert into public.bookings (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at, status)
       select j.id, a.id, j.client_id, a.worker_id, j.price_cents, $2, j.currency, j.starts_at, 'awaiting_payment'
       from public.jobs j join public.applications a on a.job_id = j.id where j.id = $1`,
      [hiringJob, feeCents(25000)],
    );
    const decision = adminJobs.decide(moderator, hiringJob, { decision: 'remove', reason: 'Fixture', expectedStatus: 'open' });
    await commitWhileWaiting(decision);
    await expect(decision).resolves.toBe('job_not_open');
    expect((await owner.query('select status from public.jobs where id = $1', [hiringJob])).rows).toEqual([{ status: 'open' }]);
    expect((await owner.query('select id from public.audit_log where target_id = $1', [hiringJob])).rows).toEqual([]);

    await owner.query('begin');
    await owner.query("update public.jobs set status = 'cancelled' where id = $1", [closingJob]);
    const apply = jobs.apply(worker, closingJob, null);
    await commitWhileWaiting(apply);
    await expect(apply).resolves.toBe('job_not_open');
    expect((await owner.query('select id from public.applications where job_id = $1', [closingJob])).rows).toEqual([]);
  } finally {
    try {
      await owner.query('rollback');
      if (committed) {
        await owner.query('begin');
        await owner.query('delete from public.notifications where user_id = $1', [client]);
        await owner.query('delete from public.bookings where job_id = any($1::uuid[])', [jobIds]);
        await owner.query('delete from public.applications where job_id = any($1::uuid[])', [jobIds]);
        await owner.query('delete from public.jobs where id = any($1::uuid[])', [jobIds]);
        await owner.query('delete from public.offerings where id = $1', [offering]);
        await owner.query('delete from public.categories where id = $1', [category]);
        await owner.query(
          'delete from public.users u where u.id = any($1::uuid[]) and not exists (select 1 from public.audit_log where actor_id = u.id)',
          [[moderator, client, worker]],
        );
        await owner.query('commit');
      }
    } finally {
      await Promise.all([owner.end(), db.end()]);
    }
  }
}, 10_000);
