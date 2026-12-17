import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresBookingRepository } from '../bookings/booking.repository.postgres';
import { PostgresChatRepository } from '../chat/chat.repository.postgres';
import type { Db } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { PostgresBlockRepository, isBlockedBetween } from './block.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const fixtureUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !fixtureUrl)('only the blocker can see or remove their row, and either direction prevents interaction', async () => {
  const conn = new Client({ connectionString: fixtureUrl });
  await conn.connect();
  try {
    await conn.query('begin');
    const first = randomUUID();
    const second = randomUUID();
    const unrelated = randomUUID();
    await conn.query(`insert into users (id, phone, is_client, is_worker, id_verified)
      values ($1, 'test:' || $1::uuid, true, false, true), ($2, 'test:' || $2::uuid, false, true, true),
             ($3, 'test:' || $3::uuid, true, false, true)`, [first, second, unrelated]);
    const [category, existingJob, openJob, offering, application] = [
      randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(),
    ] as const;
    await conn.query('insert into categories (id, name) values ($1, $2)', [category, 'Block test ' + category]);
    await conn.query(`insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
      select id, $2, $3, 'Fixture', 'Fixture', now() + interval '1 day',
        'SRID=4326;POINT(18 -33)', 'Fixture', 10000, 'open' from unnest($1::uuid[]) as t(id)`,
      [[existingJob, openJob], first, category]);
    await conn.query(`insert into offerings (id, worker_id, category_id, base_location)
      values ($1, $2, $3, 'SRID=4326;POINT(18 -33)')`, [offering, second, category]);
    await conn.query(`insert into applications (id, job_id, worker_id, offering_id)
      values ($1, $2, $3, $4)`, [application, existingJob, second, offering]);
    await conn.query('set local role jeeker_app');
    const db: Db = {
      asSystem: async () => { throw new Error('Blocks must use the request actor'); },
      asUser: async (id, work) => {
        await conn.query("select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)", [id]);
        return work(conn);
      },
    };
    for (const id of [first, second]) {
      await db.asUser(id, async (tx) => {
        const address = `${id}@example.net`;
        await tx.query('update users set email = $1 where id = $2', [address, id]);
        await tx.query('select public.confirm_own_email($1)', [address]);
      });
    }
    const repo = new PostgresBlockRepository(db);
    const blockedBetween = (actor: string, peer: string) =>
      db.asUser(actor, (tx) => isBlockedBetween(tx, actor, peer));
    expect(await repo.get(first, second)).toBe(false);
    expect(await repo.set(first, second, true)).toBe(true);
    expect(await repo.set(first, second, true)).toBe(true);
    expect(await repo.get(first, second)).toBe(true);
    expect(await repo.get(second, first)).toBe(false);
    expect(await blockedBetween(first, second)).toBe(true);
    expect(await blockedBetween(second, first)).toBe(true);
    expect(await blockedBetween(unrelated, first)).toBe(false);
    const jobs = new PostgresJobRepository(db);
    const chats = new PostgresChatRepository(db);
    const bookings = new PostgresBookingRepository(db);
    expect(await jobs.apply(second, openJob, null)).toBe('blocked');
    expect(await chats.sendMessage(second, application, 'Fixture', randomUUID())).toBe('blocked');
    expect(await jobs.setShortlisted(first, application, true)).toBe('blocked');
    expect(await bookings.hire(first, application)).toBe('blocked');
    expect(await repo.set(second, first, false)).toBe(false);
    expect(await blockedBetween(second, first)).toBe(true);
    expect(await repo.set(first, second, false)).toBe(false);
    expect(await blockedBetween(second, first)).toBe(false);
    expect(await repo.get(first, randomUUID())).toBe('not_found');
    expect(await jobs.setShortlisted(first, application, true)).toEqual({ id: application, shortlisted: true });
  } finally {
    await conn.end();
  }
});
