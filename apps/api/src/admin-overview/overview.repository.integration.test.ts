import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresAdminOverviewRepository } from './overview.repository.postgres';

test.skipIf(!hasTestDatabase)(
  'counts review jobs and open disputes as support through the app role',
  async () => {
    const { client, db } = testDatabase();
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
      const repo = new PostgresAdminOverviewRepository(db);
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
