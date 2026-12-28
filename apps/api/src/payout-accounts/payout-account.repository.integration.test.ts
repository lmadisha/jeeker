import { randomUUID } from 'node:crypto';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { expect, test } from 'vitest';

import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresPayoutAccountRepository } from './payout-account.repository.postgres';

// A test value for this file only: nothing stored may contain it.
const NUMBER = '62012345678';
const details = {
  accountHolder: 'Thandi Test',
  bankCode: '250655',
  accountNumber: NUMBER,
  accountType: 'savings' as const,
};

test.skipIf(!hasTestDatabase)(
  'saving a payout account stores a token and no bank details',
  async () => {
    const { client: conn, db } = testDatabase();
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
