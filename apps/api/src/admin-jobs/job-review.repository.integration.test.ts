import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import type { Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { createApiServer } from '../server';
import { PostgresAdminJobRepository } from './job-review.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)('a Postgres release opens the job for workers, audits it and notifies the client', async () => {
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
  const server = createApiServer({
    auth: new FakeAuthAdapter({ moderator: `test:${moderator}`, support: `test:${support}`, worker: `test:${worker}` }),
    users: new PostgresUserRepository(db),
    adminJobs: new PostgresAdminJobRepository(db),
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

    const workers = new PostgresJobRepository(db);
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
      'select actor_id, action, target_type, target_id, details from public.audit_log where target_type = $1 order by action', ['job'],
    );
    expect(rows).toEqual([
      { actor_id: moderator, action: 'job.release', target_type: 'job', target_id: held, details: {} },
      { actor_id: moderator, action: 'job.remove', target_type: 'job', target_id: removed, details: { reason: 'Not allowed' } },
    ]);
    const notices = await db.asUser(owner, (tx) => tx.query('select kind, path, params from public.notifications where user_id = $1 order by kind', [owner]));
    expect(notices.rows).toEqual([
      { kind: 'job_released', path: `/jobs/${held}`, params: { job_title: 'Held job' } },
      { kind: 'job_removed', path: `/jobs/${removed}`, params: { job_title: 'Removed job' } },
    ]);
  } finally {
    server.close();
    await client.query('rollback').finally(() => client.end());
  }
});
