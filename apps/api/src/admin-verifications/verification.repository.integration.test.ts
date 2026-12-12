import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import type { Db } from '../db';
import { createApiServer } from '../server';
import { PostgresAdminVerificationRepository } from './verification.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)('a Postgres decision is audited, notifies the owner and raises GET /v1/me to level 2', async () => {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const reviewer = randomUUID();
  const owner = randomUUID();
  const admin = randomUUID();
  const id = randomUUID();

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
    auth: new FakeAuthAdapter({ reviewer: `test:${reviewer}`, owner: `test:${owner}` }),
    users: new PostgresUserRepository(db),
    adminVerifications: new PostgresAdminVerificationRepository(db),
  });
  try {
    await client.query('begin');
    await client.query(`
      insert into public.users (id, phone, first_name, surname, date_of_birth, is_worker, admin_level)
      values ($1::uuid, 'test:' || $1::text, 'Worker', 'Fixture', '1990-01-01', true, null),
             ($2::uuid, 'test:' || $2::text, 'Moderator', 'Fixture', '1990-01-01', false, 'moderator'),
             ($3::uuid, 'test:' || $3::text, 'Admin', 'Fixture', '1990-01-01', false, 'super_admin')
    `, [owner, reviewer, admin]);
    await client.query('insert into public.id_documents (id, user_id, storage_path) values ($1, $2, $3)', [
      id, owner, `id-documents/${owner}/fixture`,
    ]);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const headers = { Authorization: 'Bearer owner' };
    await expect((await fetch(`${base}/v1/me`, { headers })).json()).resolves.toMatchObject({ level: 1 });
    const response = await fetch(`${base}/v1/admin/verifications/${id}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer', 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ verification: { id, status: 'approved' } });
    await expect((await fetch(`${base}/v1/me`, { headers })).json()).resolves.toMatchObject({ level: 2 });
    // A retry on a new key by the same moderator succeeds without a second audit row; another outcome conflicts.
    const decide = (decision: object) => fetch(`${base}/v1/admin/verifications/${id}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer', 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify(decision),
    });
    expect((await decide({ decision: 'approve' })).status).toBe(200);
    expect((await decide({ decision: 'reject', reason: 'Late' })).status).toBe(409);
    const own = randomUUID();
    await client.query('insert into public.id_documents (id, user_id, storage_path) values ($1, $2, $3)', [
      own, reviewer, `id-documents/${reviewer}/own`,
    ]);
    await expect(new PostgresAdminVerificationRepository(db).decide(reviewer, own, { decision: 'approve' })).resolves.toBe('forbidden');
    const { rows } = await db.asUser(admin, (tx) => tx.query(
      'select actor_id, action, target_type, details from public.audit_log where target_id = $1', [id],
    ));
    expect(rows).toEqual([{ actor_id: reviewer, action: 'id_document.approve', target_type: 'id_document', details: {} }]);
    const notices = await db.asUser(owner, (tx) => tx.query('select kind, path, params from public.notifications where user_id = $1', [owner]));
    expect(notices.rows).toEqual([{ kind: 'id_document_approved', path: '/verify-id', params: {} }]);
  } finally {
    server.close();
    await client.query('rollback').finally(() => client.end());
  }
});
