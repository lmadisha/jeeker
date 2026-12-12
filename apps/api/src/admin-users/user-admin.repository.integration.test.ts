import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import type { Db } from '../db';
import { createApiServer } from '../server';
import { PostgresAdminUserRepository } from './user-admin.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)(
  'a Postgres suspension refuses the user until restored, audits once and shows masked search results',
  async () => {
    const client = new Client({ connectionString: ownerUrl });
    await client.connect();
    const [moderator, support, boss, target, other, category, job] = Array.from({ length: 7 }, () => randomUUID());
    const phone = `+2770${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

    async function scoped<T>(userId: string, system: string, query: (tx: Client) => Promise<T>) {
      await client.query('savepoint request');
      try {
        await client.query('set local role jeeker_app');
        await client.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [
          userId, system,
        ]);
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
      auth: new FakeAuthAdapter({
        moderator: `test:${moderator}`, support: `test:${support}`, boss: `test:${boss}`, target: phone,
      }),
      users: new PostgresUserRepository(db),
      adminUsers: new PostgresAdminUserRepository(db),
    });
    try {
      await client.query('begin');
      await client.query(
        `insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level)
         values ($1::uuid, 'test:' || $1::text, 'Mo', 'Fixture', '1990-01-01', false, false, 'moderator'),
                ($2::uuid, 'test:' || $2::text, 'Sam', 'Fixture', '1990-01-01', false, false, 'support'),
                ($3::uuid, 'test:' || $3::text, 'Boss', 'Fixture', '1990-01-01', false, false, 'super_admin'),
                ($4::uuid, $5, 'Zelda', 'Quimby', '1990-01-01', true, false, null),
                ($6::uuid, 'test:' || $6::text, 'Zed', 'Other', '1990-01-01', false, true, null)`,
        [moderator, support, boss, target, phone, other],
      );
      await client.query("insert into public.categories (id, name) values ($1, 'User history fixture')", [category]);
      await client.query(
        `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents)
         values ($1, $2, $3, 'History job', 'Fixture', now() + interval '30 days',
                 'SRID=4326;POINT(18.42 -33.92)', '1 Private Road', 25000)`,
        [job, target, category],
      );
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const call = (method: string, path: string, actor: string, body?: object, key = randomUUID()) =>
        fetch(`${base}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${actor}`,
            'Content-Type': 'application/json',
            ...(method === 'POST' ? { 'Idempotency-Key': key } : {}),
          },
          body: body && JSON.stringify(body),
        });
      const json = async (response: Response) => (await response.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const audit = async () =>
        (await client.query(
          "select actor_id, action, target_id, details from public.audit_log where target_id = $1 and action like 'user.%' order by created_at, id",
          [target],
        )).rows;

      // Search by exact phone and by name prefix: masked, with a last initial only.
      const found = await json(await call('GET', `/v1/admin/users?q=${encodeURIComponent(phone)}`, 'support'));
      expect(found.users).toEqual([
        {
          id: target, firstName: 'Zelda', lastInitial: 'Q', maskedPhone: `+27 ••• ••• ${phone.slice(-4)}`,
          roles: ['client'], adminLevel: null, suspended: false,
        },
      ]);
      expect(JSON.stringify(found)).not.toContain(phone);
      const byName = await json(await call('GET', '/v1/admin/users?q=zelda', 'support'));
      expect(byName.users.map((user: { id: string }) => user.id)).toContain(target);
      expect((await call('GET', '/v1/admin/users?q=%25%25', 'support')).status).toBe(200);
      expect((await json(await call('GET', '/v1/admin/users?q=%25%25', 'support'))).users).toEqual([]);

      // The detail has history counts that support could not read row by row.
      const detail = await json(await call('GET', `/v1/admin/users/${target}`, 'support'));
      expect(detail.user).toMatchObject({
        id: target, userLevel: 1, suspended: false, suspendedAt: null,
        history: { jobsPosted: 1, bookingsAsClient: 0, bookingsAsWorker: 0, completedBookings: 0, openDisputes: 0, reportsAgainst: 0 },
      });
      expect(JSON.stringify(detail)).not.toMatch(/date_of_birth|payout|storage|Private Road/i);
      expect((await call('GET', `/v1/admin/users/${randomUUID()}`, 'support')).status).toBe(404);

      // Who may suspend.
      expect((await call('POST', `/v1/admin/users/${target}/suspend`, 'support', { suspend: true })).status).toBe(403);
      expect((await call('POST', `/v1/admin/users/${boss}/suspend`, 'moderator', { suspend: true })).status).toBe(403);
      expect((await call('POST', `/v1/admin/users/${moderator}/suspend`, 'moderator', { suspend: true })).status).toBe(403);
      expect((await call('POST', `/v1/admin/users/${randomUUID()}/suspend`, 'moderator', { suspend: true })).status).toBe(404);
      expect(await audit()).toEqual([]);

      // Suspend: refused everywhere but GET /v1/me, once in the audit log.
      expect((await json(await call('GET', '/v1/me/earnings', 'target'))).error?.code).not.toBe('account_suspended');
      const key = randomUUID();
      const suspend = { suspend: true, reason: 'Harassment' };
      expect((await call('POST', `/v1/admin/users/${target}/suspend`, 'moderator', suspend, key)).status).toBe(200);
      expect((await call('POST', `/v1/admin/users/${target}/suspend`, 'moderator', suspend, randomUUID())).status).toBe(200);
      const refused = await call('GET', '/v1/me/earnings', 'target');
      expect(refused.status).toBe(403);
      expect((await json(refused)).error.code).toBe('account_suspended');
      const me = await call('GET', '/v1/me', 'target');
      expect(me.status).toBe(200);
      expect((await json(me)).suspended).toBe(true);
      expect(await audit()).toEqual([
        { actor_id: moderator, action: 'user.suspend', target_id: target, details: { reason: 'Harassment' } },
      ]);
      const after = await json(await call('GET', `/v1/admin/users/${target}`, 'support'));
      expect(after.user.suspended).toBe(true);
      expect(Date.parse(after.user.suspendedAt)).toBeGreaterThan(Date.now() - 60_000);

      // Restore.
      expect((await call('POST', `/v1/admin/users/${target}/suspend`, 'moderator', { suspend: false })).status).toBe(200);
      expect((await json(await call('GET', '/v1/me/earnings', 'target'))).error?.code).not.toBe('account_suspended');
      expect((await audit()).map((row) => row.action)).toEqual(['user.suspend', 'user.restore']);

      // A super admin may suspend staff.
      expect((await call('POST', `/v1/admin/users/${support}/suspend`, 'boss', { suspend: true })).status).toBe(200);
      expect((await call('GET', '/v1/admin/users?q=Zelda', 'support')).status).toBe(403);
    } finally {
      server.close();
      await client.query('rollback').finally(() => client.end());
    }
  },
);
