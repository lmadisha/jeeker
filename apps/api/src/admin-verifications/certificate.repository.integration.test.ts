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
import { PostgresAdminVerificationRepository } from './verification.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)('a worker without the certificate cannot apply, and can once a moderator approves it', async () => {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const [worker, moderator, admin, owner, requirement, job] = Array.from({ length: 6 }, () => randomUUID()) as [string, string, string, string, string, string];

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
  const db: Db = { asUser: (actor, query) => scoped(actor, 'off', query), asSystem: (query) => scoped('', 'on', query) };
  const jobs = new PostgresJobRepository(db);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ moderator: `test:${moderator}` }),
    users: new PostgresUserRepository(db),
    adminVerifications: new PostgresAdminVerificationRepository(db),
  });
  try {
    await client.query('begin');
    // Its own category, so seeded requirements do not count.
    const { rows: [category] } = await client.query<{ id: string }>(
      "insert into public.categories (name) values ('Fixture ' || $1::text) returning id", [randomUUID()],
    );
    await client.query(`
      insert into public.users (id, phone, first_name, surname, date_of_birth, is_worker, is_client, admin_level)
      values ($1::uuid, 'test:' || $1::text, 'Worker', 'Fixture', '1990-01-01', true, false, null),
             ($2::uuid, 'test:' || $2::text, 'Moderator', 'Fixture', '1990-01-01', false, false, 'moderator'),
             ($3::uuid, 'test:' || $3::text, 'Admin', 'Fixture', '1990-01-01', false, false, 'super_admin'),
             ($4::uuid, 'test:' || $4::text, 'Client', 'Fixture', '1990-01-01', false, true, null)
    `, [worker, moderator, admin, owner]);
    const workerAddress = `${worker}@example.net`;
    await db.asUser(worker, async (tx) => {
      await tx.query('update users set email = $1 where id = $2', [workerAddress, worker]);
      await tx.query('select public.confirm_own_email($1)', [workerAddress]);
    });
    await client.query('insert into public.category_requirements (id, category_id, name) values ($1, $2, $3)', [requirement, category!.id, 'Fixture certificate']);
    await client.query(
      `insert into public.offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)')`,
      [worker, category!.id],
    );
    await client.query(
      `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents)
       values ($1, $2, $3, 't', 'd', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'a', 100)`, [job, owner, category!.id],
    );
    const point = { lat: -33, lng: 18, now: Date.now() };

    // No certificate: refused, with the name, and shown as needed.
    expect(await jobs.apply(worker, job, null)).toEqual({ kind: 'requirement_missing', names: ['Fixture certificate'] });
    expect((await jobs.findOpen(worker, job, point))?.requirements).toEqual([{ id: requirement, name: 'Fixture certificate', status: 'needed' }]);

    // Pending does not count.
    const { rows: [certificate] } = await db.asUser(worker, (tx) => tx.query<{ id: string }>(
      'insert into public.certificates (worker_id, requirement_id, storage_path) values ($1, $2, $3) returning id',
      [worker, requirement, `certificates/${worker}/fixture`],
    ));
    const id = certificate!.id;
    expect(await jobs.apply(worker, job, null)).toMatchObject({ kind: 'requirement_missing' });
    expect((await jobs.findOpen(worker, job, point))?.requirements).toEqual([{ id: requirement, name: 'Fixture certificate', status: 'pending' }]);

    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const headers = { Authorization: 'Bearer moderator', 'Content-Type': 'application/json' };
    const queue = await (await fetch(`${base}/v1/admin/verifications`, { headers })).json() as { verifications: { id: string; kind: string }[] };
    expect(queue.verifications).toContainEqual(expect.objectContaining({
      id, kind: 'certificate', userId: worker, requirementName: 'Fixture certificate',
    }));
    const decide = (decision: object) => fetch(`${base}/v1/admin/certificates/${id}/decision`, {
      method: 'POST', headers: { ...headers, 'Idempotency-Key': randomUUID() }, body: JSON.stringify(decision),
    });
    expect((await decide({ decision: 'approve' })).status).toBe(200);
    expect((await decide({ decision: 'approve' })).status).toBe(200);
    expect((await decide({ decision: 'reject', reason: 'Late' })).status).toBe(409);

    expect((await jobs.findOpen(worker, job, point))?.requirements).toEqual([{ id: requirement, name: 'Fixture certificate', status: 'approved' }]);
    expect(await jobs.apply(worker, job, null)).toMatchObject({ job_id: job, status: 'pending' });

    const audit = await db.asUser(admin!, (tx) => tx.query(
      'select actor_id, action, target_type, details from public.audit_log where target_id = $1', [id],
    ));
    expect(audit.rows).toEqual([{ actor_id: moderator, action: 'certificate.approve', target_type: 'certificate', details: {} }]);
    const notices = await db.asUser(worker, (tx) => tx.query('select kind, path, params from public.notifications where user_id = $1 and kind like $2', [worker, 'certificate%']));
    expect(notices.rows).toEqual([{ kind: 'certificate_approved', path: '/certificates', params: { certificateId: id } }]);
  } finally {
    server.close();
    await client.query('rollback').finally(() => client.end());
  }
});
