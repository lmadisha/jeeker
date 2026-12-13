import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { sanitize, type Db } from '../db';
import { PostgresSupportRequestRepository } from './support-request.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const fixtureUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !fixtureUrl)('support requests are private to the sender and closed once by staff', async () => {
  const conn = new Client({ connectionString: fixtureUrl });
  await conn.connect();
  try {
    await conn.query('begin');
    const [sender, other, staff] = [randomUUID(), randomUUID(), randomUUID()];
    await conn.query(`insert into users (id, phone, admin_level)
      values ($1, $4, null), ($2, $5, null), ($3, $6, 'support')`,
      [sender, other, staff, ...[sender, other, staff].map((id) => 'test:' + id)]);
    await conn.query('set local role jeeker_app');
    const db: Db = {
      asSystem: async () => { throw new Error('Support requests must use the request actor'); },
      asUser: async (id, work) => {
        await conn.query("select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)", [id]);
        await conn.query('savepoint attempt');
        try {
          return await work(conn);
        } catch (error) {
          await conn.query('rollback to savepoint attempt');
          throw sanitize(error);
        }
      },
    };
    const repo = new PostgresSupportRequestRepository(db);
    const input = { category: 'payment', message: 'Where is my refund?' } as const;

    const first = await repo.create(sender, 'key-1', input);
    if (typeof first === 'string') throw new Error(first);
    expect(first).toMatchObject({ replayed: false, request: { userId: sender, status: 'open', message: input.message } });
    expect(await repo.create(sender, 'key-1', input)).toEqual({ request: first.request, replayed: true });
    expect(await repo.create(sender, 'key-1', { ...input, category: 'other' })).toBe('idempotency_conflict');
    expect(await repo.create(sender, 'key-2', { ...input, bookingId: randomUUID() })).toBe('not_found');

    expect((await repo.listMine(sender)).map(({ id }) => id)).toEqual([first.request.id]);
    expect(await repo.listMine(other)).toEqual([]);
    expect((await repo.listForStaff(staff)).map(({ id }) => id)).toEqual([first.request.id]);
    expect(await repo.listForStaff(other)).toEqual([]);

    expect(await repo.close(other, first.request.id, 'close-1')).toBe('forbidden');
    expect(await repo.close(staff, randomUUID(), 'close-1')).toBe('not_found');
    const closed = await repo.close(staff, first.request.id, 'close-1');
    if (typeof closed === 'string') throw new Error(closed);
    expect(closed).toMatchObject({ replayed: false, request: { status: 'closed', closedBy: staff } });
    expect(await repo.close(staff, first.request.id, 'close-1')).toEqual({ request: closed.request, replayed: true });
    expect(await repo.create(sender, 'key-1', input)).toMatchObject({ replayed: true, request: { status: 'open' } });
  } finally {
    await conn.end();
  }
});
