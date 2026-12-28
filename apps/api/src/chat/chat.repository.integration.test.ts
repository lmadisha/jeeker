import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import type { Db } from '../db';
import { PostgresChatRepository } from './chat.repository.postgres';

const url = process.env.TEST_APP_DATABASE_URL;
const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!url || !ownerUrl)('reads and sends under RLS, including after the job closes', async () => {
  const conn = new Client({ connectionString: ownerUrl });
  await conn.connect();
  try {
    await conn.query('begin');
    // An own category without requirements, then everything runs as jeeker_app.
    const { rows: [own] } = await conn.query<{ id: string }>(
      'insert into public.categories (name) values ($1) returning id', [randomUUID()],
    );
    await conn.query('set local role jeeker_app');
    async function scope<T>(id: string, system: boolean, work: (tx: Client) => Promise<T>) {
      await conn.query("select set_config('app.user_id', $1, true), set_config('app.system', $2, true)", [id, system ? 'on' : 'off']);
      return work(conn);
    }
    const db: Db = { asUser: (id, work) => scope(id, false, work), asSystem: (work) => scope('', true, work) };
    const users = new PostgresUserRepository(db);
    async function user(role: 'client' | 'worker') {
      const { id } = await users.findOrCreateByPhone('test:' + randomUUID());
      await users.updateTypes(id, [role]);
      return id;
    }
    const client = await user('client');
    const worker = await user('worker');
    const stranger = await user('client');
    const { id: job, category_id: category } = await db.asUser(client, async (tx) => {
      const { rows } = await tx.query<{ id: string; category_id: string }>(
        `insert into jobs (client_id, category_id, title, description, starts_at, location, address, price_cents)
         values ($1, $2, 'Tables', 'Set up tables', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'Private', 10000)
         returning id, category_id`, [client, own!.id],
      );
      return rows[0]!;
    });
    const application = await db.asUser(worker, async (tx) => {
      const offering = await tx.query<{ id: string }>(
        "insert into offerings (worker_id, category_id, base_location) values ($1, $2, 'SRID=4326;POINT(18 -33)') returning id",
        [worker, category],
      );
      const { rows } = await tx.query<{ id: string }>(
        'insert into applications (job_id, offering_id, worker_id) values ($1, $2, $3) returning id',
        [job, offering.rows[0]!.id, worker],
      );
      return rows[0]!.id;
    });
    const repo = new PostgresChatRepository(db);
    expect(await repo.findParty(stranger, application)).toBe(false);
    expect(await repo.listThreads(worker)).toEqual([]);
    expect(await repo.listThreads(client)).toMatchObject([{ application_id: application, last_message: null }]);
    const first = await repo.sendMessage(client, application, 'Hello', 'one');
    expect(first).toMatchObject({ body: 'Hello', sender_id: client });
    expect(await new PostgresChatRepository(db).sendMessage(client, application, 'Hello', 'one')).toEqual(first);
    expect(await repo.sendMessage(client, application, 'Changed', 'one')).toBe('idempotency_conflict');
    await repo.sendMessage(worker, application, 'Reply', 'two');
    // Cancelling the job closes the application, and that makes the chat read-only.
    await db.asUser(client, (tx) => tx.query("update jobs set status = 'cancelled' where id = $1", [job]));
    expect(await repo.listMessages(worker, application, typeof first === 'object' ? first.id : undefined))
      .toMatchObject({ messages: [{ body: 'Reply' }], writable: false });
    expect(await repo.listThreads(worker)).toMatchObject([{ job: { id: job, title: 'Tables' }, writable: false }]);
    expect(await repo.sendMessage(worker, application, 'Closed', 'three')).toBe('thread_closed');
  } finally {
    await conn.end();
  }
});
