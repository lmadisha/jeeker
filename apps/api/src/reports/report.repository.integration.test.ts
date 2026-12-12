import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import type { Db } from '../db';
import { PostgresReportRepository } from './report.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const fixtureUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!appUrl || !fixtureUrl)('an admin can read an open report, while unrelated users cannot', async () => {
  // The fixture connection can seed admins and always rolls back. Queries under
  // test run as jeeker_app with the same actor context as the API.
  const conn = new Client({ connectionString: fixtureUrl });
  await conn.connect();
  try {
    await conn.query('begin');
    const reporter = randomUUID();
    const target = randomUUID();
    const admin = randomUUID();
    await conn.query(`insert into users (id, phone, admin_level)
      values ($1, $4, null), ($2, $5, null), ($3, $6, 'support')`,
      [reporter, target, admin, ...[reporter, target, admin].map((id) => 'test:' + id)]);
    const categoryId = randomUUID();
    const jobId = randomUUID();
    await conn.query('insert into categories (id, name) values ($1, $2)', [categoryId, 'Report fixture ' + categoryId]);
    await conn.query(`insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
      values ($1, $2, $3, 'Fixture job', 'Fixture', now(), 'SRID=4326;POINT(18 -33)', 'Fixture', 10000, 'cancelled')`,
      [jobId, target, categoryId]);
    await conn.query('set local role jeeker_app');
    const db: Db = {
      asSystem: async () => { throw new Error('Reports must use the request actor'); },
      asUser: async (id, work) => {
        await conn.query("select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)", [id]);
        return work(conn);
      },
    };
    const repo = new PostgresReportRepository(db);
    const input = { targetType: 'user', targetId: target, reason: 'other', details: 'Fixture details' } as const;
    const first = await repo.create(reporter, input);
    expect(first).toMatchObject({ created: true, report: { id: expect.any(String), status: 'open' } });
    expect(await repo.create(reporter, { ...input, reason: 'unsafe' })).toMatchObject({
      created: false, report: typeof first === 'object' && first.report,
    });
    const read = (actorId: string) => db.asUser(actorId, async (tx) =>
      (await tx.query('select status, reason, details from reports where reporter_id = $1', [reporter])).rows);
    expect(await read(target)).toEqual([]);
    const expected = [{ status: 'open', reason: 'other', details: 'Fixture details' }];
    expect(await read(reporter)).toEqual(expected);
    expect(await read(admin)).toEqual(expected);

    const jobReport = { targetType: 'job', targetId: jobId, reason: 'unsafe' } as const;
    expect(await repo.create(target, jobReport)).toBe('cannot_report_self');
    expect(await repo.create(reporter, { ...jobReport, targetId: randomUUID() })).toBe('not_found');
    expect(await repo.create(reporter, jobReport)).toMatchObject({ created: true, report: { status: 'open' } });
  } finally {
    await conn.end();
  }
});
