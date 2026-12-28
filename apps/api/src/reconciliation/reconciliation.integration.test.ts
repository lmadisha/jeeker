import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { PostgresAdminOverviewRepository } from '../admin-overview/overview.repository.postgres';
import { createDb, createSystemDb } from '../db';
import { createApiServer } from '../server';
import { PostgresReconciliationRepository } from './reconciliation.repository.postgres';

const { TEST_APP_DATABASE_URL, TEST_DATABASE_URL, TEST_SYSTEM_DATABASE_URL } = process.env;

test.skipIf(!TEST_APP_DATABASE_URL || !TEST_DATABASE_URL || !TEST_SYSTEM_DATABASE_URL)(
  'persists a test-provider difference through the system role and exposes it in the finance overview',
  async () => {
    const owner = new Client({ connectionString: TEST_DATABASE_URL });
    const system = createSystemDb(TEST_SYSTEM_DATABASE_URL!);
    const db = createDb(TEST_APP_DATABASE_URL!, system);
    const id = randomUUID();
    const reference = randomUUID();
    const from = '2099-12-11T00:00:00.000Z';
    const to = '2099-12-12T00:00:00.000Z';
    const paymentProvider = new FakePaymentProvider('test-provider-key');
    paymentProvider.injectTransaction({
      id: randomUUID(), reference, type: 'charge', at: from, amount: { cents: 1200, currency: 'ZAR' },
    });
    const server = createApiServer({
      tasksSecret: 'test-scheduler-credential',
      paymentProvider,
      reconciliation: new PostgresReconciliationRepository(db, system),
      adminOverview: new PostgresAdminOverviewRepository(db),
      auth: new FakeAuthAdapter({ finance: id }),
      users: new InMemoryUserRepository([{
        id, types: [], idVerified: false, hasPayoutAccount: false, detailsComplete: true,
        adminLevel: 'finance', suspended: false,
      }]),
    });
    let seeded = false;
    await owner.connect();
    try {
      const { rows: [schema] } = await owner.query<{ reconciliation: string | null }>(
        "select to_regclass('public.reconciliation_runs') as reconciliation",
      );
      if (!schema?.reconciliation) throw new Error('Apply 20261212204000_create_reconciliation.sql before running this test');
      await owner.query("insert into public.users (id, phone, admin_level) values ($1, $2, 'finance')", [id, `test:${id}`]);
      seeded = true;
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const task = (key: string) => fetch(`${base}/v1/tasks/reconcile?from=${from}&to=${to}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer test-scheduler-credential', 'Idempotency-Key': key },
      });
      const response = await task('check');
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ status: 'differences', checked: 1, differences: 1 });
      expect((await task('rerun')).status).toBe(200);
      const persisted = await owner.query(
        'select id from public.reconciliation_runs where period_from = $1 and period_to = $2', [from, to],
      );
      expect(persisted.rowCount).toBe(1);
      const get = (path: string) => fetch(base + path, { headers: { Authorization: 'Bearer finance' } });
      await expect((await get('/v1/admin/overview')).json()).resolves.toMatchObject({
        paymentAlerts: { date: '2099-12-11', differenceCount: 1, status: 'differences' },
      });
      await expect((await get('/v1/admin/reconciliation/latest')).json()).resolves.toMatchObject({
        differences: [{ kind: 'missing_in_ledger', reference, ledgerCents: null, providerCents: 1200, currency: 'ZAR' }],
      });
    } finally {
      server.close();
      await Promise.all([
        db.end(), system.end(),
        seeded
          ? owner.query('delete from public.reconciliation_runs where period_from = $1 and period_to = $2', [from, to])
            .finally(() => owner.query('delete from public.users where id = $1', [id]))
            .finally(() => owner.end())
          : owner.end(),
      ]);
    }
  },
);
