import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresAdminVerificationRepository } from './verification.repository.postgres';

test.skipIf(!hasTestDatabase)('a Postgres decision is audited, notifies the owner and raises GET /v1/me to level 2', async () => {
  const { client, db, systemDb } = testDatabase();
  await client.connect();
  const reviewer = randomUUID();
  const owner = randomUUID();
  const admin = randomUUID();
  const id = randomUUID();

  const server = createApiServer({
    auth: new FakeAuthAdapter({ reviewer: `test:${reviewer}`, owner: `test:${owner}` }),
    users: new PostgresUserRepository(db, systemDb),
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
