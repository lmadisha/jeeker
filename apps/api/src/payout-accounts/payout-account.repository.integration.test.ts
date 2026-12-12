import { randomUUID } from 'node:crypto';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { expect, test } from 'vitest';

import type { Db } from '../db';
import { PostgresPayoutAccountRepository } from './payout-account.repository.postgres';

const appUrl = process.env.TEST_APP_DATABASE_URL;
const fixtureUrl = process.env.TEST_DATABASE_URL;
// A test value for this file only: nothing stored may contain it.
const NUMBER = '62012345678';
const details = {
  accountHolder: 'Thandi Test',
  bankCode: '250655',
  accountNumber: NUMBER,
  accountType: 'savings' as const,
};

test.skipIf(!appUrl || !fixtureUrl)(
  'saving a payout account stores a token and no bank details',
  async () => {
    const conn = new Client({ connectionString: fixtureUrl });
    await conn.connect();
    try {
      await conn.query('begin');
      const worker = randomUUID();
      const client = randomUUID();
      await conn.query(
        `insert into users (id, phone, is_client, is_worker, id_verified)
      values ($1, 'test:' || $1::uuid, false, true, true), ($2, 'test:' || $2::uuid, true, false, true)`,
        [worker, client],
      );
      await conn.query('set local role jeeker_app');
      const db: Db = {
        asSystem: async () => {
          throw new Error('Payout accounts must use the request actor');
        },
        asUser: async (id, work) => {
          await conn.query(
            "select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)",
            [id],
          );
          return work(conn);
        },
      };
      const accounts = new PostgresPayoutAccountRepository(db);
      expect(await accounts.find(worker)).toBeNull();

      const provider = new FakePaymentProvider('integration-test-key');
      const { token } = await provider.registerPayoutAccount({
        reference: worker,
        idempotencyKey: randomUUID(),
        details,
      });
      await accounts.save(worker, token);
      const replaced = await accounts.save(worker, `${token}-2`);
      expect(await accounts.find(worker)).toEqual({ updatedAt: replaced.updatedAt });

      await conn.query('reset role');
      const rows = await conn.query<{ row: string }>(
        'select p::text as row from public.payout_accounts p where user_id = $1',
        [worker],
      );
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0]!.row).toContain(`${token}-2`);
      expect(rows.rows[0]!.row).not.toContain(NUMBER);
      const columns = await conn.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'payout_accounts'",
      );
      expect(columns.rows.map((c) => c.column_name).sort()).toEqual([
        'created_at',
        'provider_token',
        'updated_at',
        'user_id',
      ]);
    } finally {
      await conn.query('rollback').catch(() => undefined);
      await conn.end();
    }
  },
);
