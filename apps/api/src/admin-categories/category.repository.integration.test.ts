import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { PostgresAdminAuditRepository } from '../admin-audit/audit.repository.postgres';
import type { Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { createApiServer } from '../server';
import { PostgresAdminCategoryRepository } from './category.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)(
  'a super admin creates a category that Post a job and Add a category then list; nobody else can',
  async () => {
    const client = new Client({ connectionString: ownerUrl });
    await client.connect();
    const boss = randomUUID();
    const moderator = randomUUID();
    const worker = randomUUID();
    const name = `Fixture ${boss.slice(0, 8)}`;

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
      auth: new FakeAuthAdapter({ boss: `test:${boss}`, moderator: `test:${moderator}`, worker: `test:${worker}` }),
      users: new PostgresUserRepository(db),
      jobs: new PostgresJobRepository(db),
      adminCategories: new PostgresAdminCategoryRepository(db),
      adminAudit: new PostgresAdminAuditRepository(db),
    });
    try {
      await client.query('begin');
      await client.query(
        `insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level)
         values ($1::uuid, 'test:' || $1::text, 'Boss', 'Fixture', '1990-01-01', false, false, 'super_admin'),
                ($2::uuid, 'test:' || $2::text, 'Mo', 'Fixture', '1990-01-01', false, false, 'moderator'),
                ($3::uuid, 'test:' || $3::text, 'Sam', 'Fixture', '1990-01-01', false, true, null)`,
        [boss, moderator, worker],
      );
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      let n = 0;
      const call = (method: string, path: string, token: string, body?: unknown) =>
        fetch(`${base}${path}`, {
          method,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': `k${n++}` },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const json = async (response: Response) => (await response.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const listed = async () =>
        (await json(await call('GET', '/v1/categories', 'worker'))).categories.map((c: { name: string }) => c.name);

      expect((await call('POST', '/v1/admin/categories', 'moderator', { name, needsReview: false, isActive: true })).status).toBe(403);
      expect(await listed()).not.toContain(name);

      const created = await call('POST', '/v1/admin/categories', 'boss', { name: ` ${name} `, needsReview: true, isActive: true });
      expect(created.status).toBe(201);
      const { category } = await json(created);
      expect(category).toEqual({ id: expect.any(String), name, needsReview: true, isActive: true });
      expect(await listed()).toContain(name);

      const taken = await call('POST', '/v1/admin/categories', 'boss', { name: name.toUpperCase(), needsReview: false, isActive: true });
      expect(taken.status).toBe(409);
      expect((await json(taken)).error.code).toBe('name_taken');

      const added = await call('POST', `/v1/admin/categories/${category.id}/requirements`, 'boss', { name: 'Ladder training', isActive: true });
      expect(added.status).toBe(201);
      const { requirement } = await json(added);
      expect((await call('PUT', `/v1/admin/categories/${category.id}/requirements/${requirement.id}`, 'boss', { name: 'Ladder training', isActive: false })).status).toBe(200);
      expect((await call('PUT', `/v1/admin/categories/${randomUUID()}/requirements/${requirement.id}`, 'boss', { name: 'Ladder training', isActive: true })).status).toBe(404);
      const all = (await json(await call('GET', '/v1/admin/categories', 'boss'))).categories;
      expect(all.find((c: { id: string }) => c.id === category.id).requirements).toEqual([
        { id: requirement.id, name: 'Ladder training', isActive: false },
      ]);
      expect((await call('GET', '/v1/admin/categories', 'moderator')).status).toBe(403);

      expect((await call('PUT', `/v1/admin/categories/${category.id}`, 'boss', { name, needsReview: true, isActive: false })).status).toBe(200);
      expect(await listed()).not.toContain(name);
      expect(
        (await json(await call('GET', '/v1/admin/categories', 'boss'))).categories.find((c: { id: string }) => c.id === category.id),
      ).toMatchObject({ isActive: false });

      const { rows } = await client.query(
        `select action, actor_id, details from public.audit_log where target_id in ($1, $2) order by created_at, id`,
        [category.id, requirement.id],
      );
      expect(rows.map((row) => [row.action, row.actor_id])).toEqual([
        ['category.create', boss],
        ['category_requirement.create', boss],
        ['category_requirement.update', boss],
        ['category.update', boss],
      ]);
      expect(rows[3].details).toEqual({ from: { is_active: true }, to: { is_active: false } });
    } finally {
      server.close();
      await client.query('rollback').finally(() => client.end());
    }
  },
);
