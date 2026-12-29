import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { PaymentProvider } from '@jeeker/payments';
import type { FailedPaymentKind } from '@jeeker/shared';
import { Client } from 'pg';
import { expect, test } from 'vitest';

import { RefundDispatcher } from '../cancellations/refund-dispatcher';
import { createDb, createSystemDb, type SystemDb } from '../db';
import { PayoutDispatcher } from '../payouts/dispatcher';
import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresFailedPaymentRepository } from './failed-payment.repository.postgres';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;
const fixture = () => readFileSync(new URL('../../../../database/tests/core_access_fixture.sql', import.meta.url), 'utf8');

const kinds = {
  refund: {
    table: 'booking_refunds', key: 'booking_id', call: 'refund', amountCents: 9000,
    insert: `insert into public.booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
             values (md5('cancel-job-booking')::uuid, 9000, 'ZAR', 'refund:' || md5('cancel-job-booking')::uuid, md5('client')::uuid)
             returning booking_id as id, idempotency_key`,
  },
  payout: {
    table: 'payouts', key: 'booking_id', call: 'releasePayout', amountCents: 2000,
    insert: `insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
             values (md5('cancel-job-booking')::uuid, 2000, 'ZAR', 'payout:' || md5('cancel-job-booking')::uuid)
             returning booking_id as id, idempotency_key`,
  },
  unmatched_charge: {
    table: 'unmatched_charges', key: 'id', call: 'refundCharge', amountCents: 11500,
    insert: `insert into public.unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason)
             values ('late-' || gen_random_uuid(), md5('cancel-job-booking')::uuid::text, md5('cancel-job-booking')::uuid, 11500, 'ZAR', 'duplicate_charge')
             returning id, idempotency_key`,
  },
} as const;

test.skipIf(!hasTestDatabase).each(Object.keys(kinds) as FailedPaymentKind[])(
  'a %s the provider refused 8 times can be sent again and again, with the same key and amount',
  async (kind) => {
    const { table, key, call, amountCents, insert } = kinds[kind];
    const { client, db, systemDb } = testDatabase();
    await client.connect();
    try {
      await client.query('begin');
      await client.query(fixture());
      const { rows: [row] } = await client.query<{ id: string; idempotency_key: string }>(insert);
      const { rows: [actor] } = await client.query<{ id: string }>("select md5('finance')::uuid as id");
      // Only this row is due: what other files saved for good stays out of the dispatcher's way.
      await client.query(`update public.${table} set next_attempt_at = now() + interval '1 day' where ${key} <> $1`, [row!.id]);

      let refuse = true;
      const calls: { idempotencyKey: string; amount: unknown }[] = [];
      const send = async (input: { idempotencyKey: string; amount: unknown }) => {
        calls.push(input);
        if (refuse) throw new Error('refused');
        return { id: 'operation' };
      };
      const provider = { [call]: send } as unknown as PaymentProvider;
      const dispatcher = kind === 'payout'
        ? new PayoutDispatcher(systemDb, provider, { mode: 'test' })
        : new RefundDispatcher(systemDb, provider, { mode: 'test' });
      const state = async () => (await client.query(
        `select status, attempts, provider_operation_id from public.${table} where ${key} = $1`, [row!.id],
      )).rows[0];

      const refuseEightTimes = async () => {
        const before = calls.length;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          await client.query(`update public.${table} set next_attempt_at = now() where ${key} = $1`, [row!.id]);
          await dispatcher.dispatch();
        }
        // A failed row is left alone, so one more sweep asks nothing.
        await dispatcher.dispatch();
        expect(calls).toHaveLength(before + 8);
        expect(await state()).toMatchObject({ status: 'failed', attempts: 8 });
      };
      await refuseEightTimes();

      const repo = new PostgresFailedPaymentRepository(db);
      const listed = async () => {
        const list = await repo.list(actor!.id);
        if (list === 'forbidden') throw new Error('forbidden');
        return list.filter((payment) => payment.id === row!.id);
      };
      const inList = [expect.objectContaining({
        kind, id: row!.id, amountCents, currency: 'ZAR', attempts: 8, jobTitle: 'cancel-job',
        errorCode: kind === 'payout' ? 'payout_provider_error' : 'refund_provider_error',
        reason: kind === 'unmatched_charge' ? 'duplicate_charge' : null,
        providerEventId: kind === 'unmatched_charge' ? expect.stringMatching(/^late-/) : null,
        failedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      })];

      expect(await listed()).toEqual(inList);

      expect(await repo.retry(actor!.id, kind, row!.id)).toBe('queued');
      expect(await listed()).toEqual([]);
      await refuseEightTimes();
      expect(await listed()).toEqual(inList);

      expect(await repo.retry(actor!.id, kind, row!.id)).toBe('queued');
      expect(await listed()).toEqual([]);
      refuse = false;
      await dispatcher.dispatch();
      expect(await state()).toEqual({ status: 'sent', attempts: 1, provider_operation_id: 'operation' });
      expect(calls).toHaveLength(17);
      expect(calls[0]).toMatchObject({ idempotencyKey: row!.idempotency_key, amount: { cents: amountCents, currency: 'ZAR' } });
      // The whole request stays the same, with its destination or charge.
      for (const made of calls) expect(made).toEqual(calls[0]);
      expect(await repo.retry(actor!.id, kind, row!.id)).toBe('not_failed');
    } finally {
      await client.query('rollback');
      await client.end();
    }
  },
);

test.skipIf(!url || !appUrl || !systemUrl)('four clicks at the same moment queue the payment once', async () => {
  const owner = new Client({ connectionString: url });
  const systemDb: SystemDb & { end(): Promise<void> } = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, systemDb);
  await owner.connect();
  const staff = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  let id: string | undefined;
  try {
    for (const userId of staff) {
      await owner.query("insert into public.users (id, phone, admin_level) values ($1, $2, 'finance')", [userId, `test:${userId}`]);
    }
    const { rows: [charge] } = await owner.query<{ id: string }>(
      `insert into public.unmatched_charges (provider_event_id, reference, amount_cents, currency, reason, status, attempts, last_error)
       values ($1, 'nobody knows this', 500, 'ZAR', 'unknown_booking', 'failed', 8, 'refund_provider_error') returning id`,
      [`late-${randomUUID()}`],
    );
    id = charge!.id;
    const repo = new PostgresFailedPaymentRepository(db);
    const outcomes = await Promise.all(staff.map((userId) => repo.retry(userId, 'unmatched_charge', id!)));
    expect(outcomes.sort()).toEqual(['not_failed', 'not_failed', 'not_failed', 'queued']);
    const { rows } = await owner.query(
      "select action from public.audit_log where target_type = 'unmatched_charge' and target_id = $1", [id],
    );
    expect(rows).toEqual([{ action: 'unmatched_charge.retry' }]);
  } finally {
    // Saved for good: leave nothing that a sweep would send.
    if (id) await owner.query("update public.unmatched_charges set status = 'sent', provider_operation_id = 'test' where id = $1", [id]);
    await Promise.all([owner.end(), db.end(), systemDb.end()]);
  }
});

test.skipIf(!hasTestDatabase)('refuses a moderator and an own booking, and does not find an unknown payment', async () => {
  const { client, db } = testDatabase();
  await client.connect();
  try {
    await client.query('begin');
    await client.query(fixture());
    const { rows: [row] } = await client.query<{ id: string }>(kinds.payout.insert);
    await client.query("update public.payouts set status = 'failed', attempts = 8, last_error = 'payout_provider_error' where booking_id = $1", [row!.id]);
    const { rows: [ids] } = await client.query<{ finance: string; moderator: string; client: string }>(
      "select md5('finance')::uuid as finance, md5('moderator')::uuid as moderator, md5('client')::uuid as client",
    );
    const repo = new PostgresFailedPaymentRepository(db);
    expect(await repo.list(ids!.moderator)).toBe('forbidden');
    expect(await repo.retry(ids!.moderator, 'payout', row!.id)).toBe('forbidden');
    await client.query("update public.users set is_client = false, admin_level = 'finance' where id = $1", [ids!.client]);
    expect(await repo.list(ids!.client)).not.toContainEqual(expect.objectContaining({ id: row!.id }));
    expect(await repo.retry(ids!.client, 'payout', row!.id)).toBe('forbidden');
    for (const kind of Object.keys(kinds) as FailedPaymentKind[]) {
      expect(await repo.retry(ids!.finance, kind, randomUUID())).toBe('not_found');
    }
    expect((await client.query('select status from public.payouts where booking_id = $1', [row!.id])).rows)
      .toEqual([{ status: 'failed' }]);
  } finally {
    await client.query('rollback');
    await client.end();
  }
});
