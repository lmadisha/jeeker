import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { PostgresAdminJobRepository } from '../admin-jobs/job-review.repository.postgres';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import type { Db } from '../db';
import { createApiServer } from '../server';
import { PostgresAdminAuditRepository } from './audit.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !ownerUrl)(
  'a super admin reads the merged log and changes levels; nobody else can',
  async () => {
    const client = new Client({ connectionString: ownerUrl });
    await client.connect();
    const boss = randomUUID();
    const moderator = randomUUID();
    const finance = randomUUID();
    const staff = randomUUID();
    const owner = randomUUID();
    const worker = randomUUID();
    const category = randomUUID();
    const offering = randomUUID();
    const job = randomUUID();
    const application = randomUUID();
    const booking = randomUUID();

    async function scoped<T>(userId: string, system: string, query: (tx: Client) => Promise<T>) {
      await client.query('savepoint request');
      try {
        await client.query('set local role jeeker_app');
        await client.query(
          "select set_config('app.user_id', $1, true), set_config('app.system', $2, true)",
          [userId, system],
        );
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
        boss: `test:${boss}`,
        moderator: `test:${moderator}`,
        finance: `test:${finance}`,
      }),
      users: new PostgresUserRepository(db),
      adminJobs: new PostgresAdminJobRepository(db),
      adminAudit: new PostgresAdminAuditRepository(db),
    });
    try {
      await client.query('begin');
      await client.query(
        `
      insert into public.users (id, phone, first_name, surname, date_of_birth, is_client, is_worker, admin_level)
      values ($1::uuid, 'test:' || $1::text, 'Boss', 'Fixture', '1990-01-01', false, false, 'super_admin'),
             ($2::uuid, 'test:' || $2::text, 'Mo', 'Fixture', '1990-01-01', false, false, 'moderator'),
             ($3::uuid, 'test:' || $3::text, 'Fin', 'Fixture', '1990-01-01', false, false, 'finance'),
             ($4::uuid, 'test:' || $4::text, 'New', 'Fixture', '1990-01-01', false, false, null),
             ($5::uuid, 'test:' || $5::text, 'Ari', 'Fixture', '1990-01-01', true, false, null),
             ($6::uuid, 'test:' || $6::text, 'Sam', 'Fixture', '1990-01-01', false, true, null)
    `,
        [boss, moderator, finance, staff, owner, worker],
      );
      await client.query("insert into public.categories (id, name) values ($1, 'Audit fixture')", [
        category,
      ]);
      await client.query(
        'insert into public.offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, $4)',
        [offering, worker, category, 'SRID=4326;POINT(18.42 -33.92)'],
      );
      await client.query(
        `insert into public.jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       values ($1, $2, $3, 'Job', 'Fixture', now() + interval '30 days', 'SRID=4326;POINT(18.42 -33.92)', '1 Road', 10000, 'filled')`,
        [job, owner, category],
      );
      await client.query(
        'insert into public.applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
        [application, job, worker, offering],
      );
      await client.query(
        `insert into public.bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
       values ($1, $2, $3, $4, $5, 10000, 1500, 'ZAR', 'awaiting_payment', now())`,
        [booking, job, application, owner, worker],
      );
      await client.query(
        `insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
       values ($1, 'hold', 11500, 'ZAR', $2)`,
        [booking, `audit-${booking}`],
      );

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const call = (method: string, path: string, actor: string, body?: object) =>
        fetch(`${base}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${actor}`,
            'Content-Type': 'application/json',
            ...(body ? { 'Idempotency-Key': randomUUID() } : {}),
          },
          body: body && JSON.stringify(body),
        });
      const level = (target: string, to: string | null, actor = 'boss') =>
        call('PUT', `/v1/admin/users/${target}/admin-level`, actor, { level: to });

      for (const actor of ['moderator', 'finance']) {
        expect((await call('GET', '/v1/admin/audit-log', actor)).status).toBe(403);
        expect((await level(staff, 'support', actor)).status).toBe(403);
      }
      expect((await level(staff, 'support')).status).toBe(200);
      expect((await level(staff, 'support')).status).toBe(200);
      expect((await level(boss, 'support')).status).toBe(403);
      expect((await level(owner, 'support')).status).toBe(409);
      expect((await level(worker, null)).status).toBe(409);
      expect((await level(randomUUID(), 'support')).status).toBe(404);
      // A database-level refusal for a non-super-admin, even if the route check were bypassed.
      await expect(
        new PostgresAdminAuditRepository(db).setLevel(moderator, staff, 'finance'),
      ).resolves.toBe('forbidden');
      await expect(
        new PostgresAdminAuditRepository(db).setLevel(boss, staff, 'finance'),
      ).resolves.toBe('ok');
      await expect(new PostgresAdminAuditRepository(db).setLevel(boss, boss, null)).resolves.toBe(
        'own_row',
      );

      const staffList = (await (await call('GET', '/v1/admin/staff', 'boss')).json()) as {
        staff: { id: string; level: string }[];
      };
      expect(staffList.staff.find(({ id }) => id === staff)).toMatchObject({ level: 'finance' });
      expect(staffList.staff.map(({ id }) => id)).not.toContain(owner);

      // The database may hold other rows, so look at this test's own by type and id.
      type Entry = {
        kind: string;
        action?: string;
        targetId?: string;
        details?: object;
        actorFirstName?: string;
        bookingId?: string;
      };
      const log = (await (
        await call('GET', '/v1/admin/audit-log?targetType=user', 'boss')
      ).json()) as { entries: Entry[] };
      const changes = log.entries.filter(({ targetId }) => targetId === staff);
      expect(changes.map(({ details }) => details)).toEqual([
        { from: 'support', to: 'finance' },
        { from: null, to: 'support' },
      ]);
      expect(changes[0]).toMatchObject({
        kind: 'admin',
        action: 'admin_level.set',
        actorFirstName: 'Boss',
      });

      const money = (await (
        await call('GET', '/v1/admin/audit-log?targetType=booking', 'boss')
      ).json()) as { entries: Entry[] };
      expect(money.entries.every(({ kind }) => kind === 'money')).toBe(true);
      expect(money.entries.filter(({ bookingId }) => bookingId === booking)).toEqual([
        expect.objectContaining({ type: 'hold', amountCents: 11500, currency: 'ZAR' }),
      ]);
    } finally {
      server.close();
      await client.query('rollback').finally(() => client.end());
    }
  },
);
