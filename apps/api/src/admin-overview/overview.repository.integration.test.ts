import { readFile } from 'node:fs/promises';

import { Client } from 'pg';
import { expect, test } from 'vitest';

import { PostgresAdminOverviewRepository } from './overview.repository.postgres';

const ownerUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!ownerUrl || !process.env.TEST_APP_DATABASE_URL)(
  'counts review jobs and open disputes as support through the app role',
  async () => {
    const client = new Client({ connectionString: ownerUrl });
    await client.connect();
    try {
      // Keep fixtures and the expected counts in the same snapshot, isolated from other suites.
      await client.query('begin isolation level repeatable read');
      const before = await client.query<{ jobs: string; disputes: string; pending: string; reports: string }>(`
        select (select count(*) from jobs where status = 'in_review') as jobs,
               (select count(*) from disputes where status = 'open') as disputes,
               (select count(*) from id_documents where status = 'pending') + (select count(*) from certificates where status = 'pending') as pending,
               (select count(*) from reports where status = 'open') as reports
      `);
      const fixture = await readFile(new URL('../../../../database/tests/core_access_fixture.sql', import.meta.url), 'utf8');
      await client.query(fixture);
      await client.query(`
        insert into disputes (booking_id, raised_by, reason, status)
        values (md5('funded-job-booking')::uuid, md5('client')::uuid, 'Fixture open dispute', 'open'),
               (md5('cancel-job-booking')::uuid, md5('client')::uuid, 'Fixture resolved dispute', 'resolved')
      `);
      const actor = await client.query<{ id: string }>("select md5('support')::uuid as id");
      await client.query('set local role jeeker_app');
      const repo = new PostgresAdminOverviewRepository({
        asSystem: () => { throw new Error('Overview must use the signed-in actor'); },
        async asUser(userId, query) {
          await client.query("select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)", [userId]);
          return query(client);
        },
      });
      await expect(repo.countQueues(actor.rows[0]!.id)).resolves.toEqual({
        jobsInReview: Number(before.rows[0]!.jobs) + 1,
        openDisputes: Number(before.rows[0]!.disputes) + 1,
        pendingVerifications: Number(before.rows[0]!.pending),
        openReports: Number(before.rows[0]!.reports),
      });
    } finally {
      await client.query('rollback').finally(() => client.end());
    }
  },
);
