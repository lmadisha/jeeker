import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import type { Db } from '../db';
import { createApiServer } from '../server';
import { PostgresAdminReportRepository } from './report-review.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)('a Postgres decision moves a report out of the queue and into the audit log', async () => {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const [moderator, support, reporter, target, other] = Array.from({ length: 5 }, randomUUID) as [string, string, string, string, string];
  const [byMe, aboutMe, aboutUser, aboutUserToo, aboutJob] = Array.from({ length: 5 }, randomUUID) as [string, string, string, string, string];
  const job = randomUUID();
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
    auth: new FakeAuthAdapter({ moderator: `test:${moderator}`, support: `test:${support}` }),
    users: new PostgresUserRepository(db),
    adminReports: new PostgresAdminReportRepository(db),
  });
  try {
    await client.query('begin');
    await client.query(`
      insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level)
      values ($1::uuid, 'test:' || $1::text, 'Moderator', 'Fixture', '1990-01-01', false, false, 'moderator'),
             ($2::uuid, 'test:' || $2::text, 'Support', 'Fixture', '1990-01-01', false, false, 'support'),
             ($3::uuid, 'test:' || $3::text, 'Ari', 'Fixture', '1990-01-01', true, false, null),
             ($4::uuid, 'test:' || $4::text, 'Wen', 'Fixture', '1990-01-01', false, true, null),
             ($5::uuid, 'test:' || $5::text, 'Xi', 'Fixture', '1990-01-01', false, true, null)
    `, [moderator, support, reporter, target, other]);
    await client.query("insert into public.categories (id, name) values ($1, 'Report fixture')", [category]);
    await client.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       values ($1, $2, $3, 'Mow the lawn', 'Fixture', now() + interval '30 days', 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 25000, 'open')`,
      [job, other, category],
    );
    const file = (id: string, by: string, user: string | null, onJob: string | null, minutes: number) => client.query(
      `insert into public.reports (id, reporter_id, target_user_id, target_job_id, reason, details, created_at)
       values ($1, $2, $3, $4, 'harassment', 'Rude', now() - make_interval(mins => $5))`,
      [id, by, user, onJob, minutes],
    );
    await file(aboutUser, reporter, target, null, 50);
    await file(aboutUserToo, other, target, null, 40);
    await file(aboutJob, reporter, null, job, 30);
    await file(byMe, moderator, target, null, 20);
    await file(aboutMe, reporter, moderator, null, 10);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = (path: string, actor: string, body?: object) => fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json', ...(body ? { 'Idempotency-Key': randomUUID() } : {}) },
      body: body && JSON.stringify(body),
    });
    // Only this test's reports are compared: other reports may exist in a shared database.
    const mine = new Set([aboutUser, aboutUserToo, aboutJob, byMe, aboutMe]);
    const queue = async () => ((await (await call('/v1/admin/reports', 'moderator')).json()) as { reports: { id: string; target: unknown; openForTarget: number }[] })
      .reports.filter(({ id }) => mine.has(id));
    const listed = await queue();
    expect(listed.map(({ id }) => id)).toEqual([aboutUser, aboutUserToo, aboutJob]);
    expect(listed[0]).toMatchObject({ target: { type: 'user', id: target, firstName: 'Wen' }, openForTarget: 3 });
    expect(listed[2]).toMatchObject({ target: { type: 'job', id: job, title: 'Mow the lawn' }, openForTarget: 1 });
    expect((await call('/v1/admin/reports', 'support')).status).toBe(403);

    const done = await call(`/v1/admin/reports/${aboutUser}/decision`, 'moderator', { decision: 'action', note: 'Warned' });
    await expect(done.json()).resolves.toEqual({ report: { id: aboutUser, status: 'actioned' } });
    expect((await queue()).map(({ id }) => id)).toEqual([aboutUserToo, aboutJob]);
    // Same decider, same outcome, new key: accepted, one audit row. Other outcome: conflict.
    expect((await call(`/v1/admin/reports/${aboutUser}/decision`, 'moderator', { decision: 'action' })).status).toBe(200);
    expect((await call(`/v1/admin/reports/${aboutUser}/decision`, 'moderator', { decision: 'dismiss' })).status).toBe(409);
    expect((await call(`/v1/admin/reports/${aboutJob}/decision`, 'moderator', { decision: 'dismiss' })).status).toBe(200);
    for (const id of [byMe, aboutMe]) {
      expect((await call(`/v1/admin/reports/${id}/decision`, 'moderator', { decision: 'dismiss' })).status).toBe(403);
    }
    expect((await call(`/v1/admin/reports/${randomUUID()}/decision`, 'moderator', { decision: 'dismiss' })).status).toBe(404);
    expect((await call(`/v1/admin/reports/${aboutUserToo}/decision`, 'support', { decision: 'dismiss' })).status).toBe(403);

    const { rows } = await client.query(
      "select actor_id, action, target_id, details from public.audit_log where target_type = 'report' and target_id = any($1) order by action",
      [[...mine]],
    );
    expect(rows).toEqual([
      { actor_id: moderator, action: 'report.action', target_id: aboutUser, details: { reason: 'Warned' } },
      { actor_id: moderator, action: 'report.dismiss', target_id: aboutJob, details: {} },
    ]);
    const stored = await client.query('select status, decided_by, decision_note from public.reports where id = $1', [aboutUser]);
    expect(stored.rows).toEqual([{ status: 'actioned', decided_by: moderator, decision_note: 'Warned' }]);
  } finally {
    server.close();
    await client.query('rollback').finally(() => client.end());
  }
});
