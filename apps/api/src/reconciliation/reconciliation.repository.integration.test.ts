import { randomUUID } from 'node:crypto';

import type { ProviderTransaction, TransactionRange } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { hasTestDatabase, testDatabase } from '../testing/database';
import { compareTransactions } from './compare';
import { PostgresReconciliationRepository } from './reconciliation.repository.postgres';

const before: TransactionRange = { from: '2097-02-01T00:00:00.000Z', to: '2097-02-02T00:00:00.000Z' };
const day1: TransactionRange = { from: '2097-03-01T00:00:00.000Z', to: '2097-03-02T00:00:00.000Z' };
const day2: TransactionRange = { from: '2097-03-02T00:00:00.000Z', to: '2097-03-03T00:00:00.000Z' };
const heldAt = '2097-02-01T12:00:00.000Z';
const writtenAt = '2097-03-01T12:00:00.000Z';
const sentAt = '2097-03-02T12:00:00.000Z';

describe.skipIf(!hasTestDatabase)('PostgresReconciliationRepository', () => {
  const { client, db, systemDb } = testDatabase();
  const repo = new PostgresReconciliationRepository(db, systemDb);
  const [clientId, workerId, financeId, categoryId, offeringId, bookingId] = Array.from(
    { length: 6 }, () => randomUUID(),
  ) as [string, string, string, string, string, string];
  let provider: FakePaymentProvider;

  const append = (type: 'hold' | 'release' | 'refund', cents: number, at: string) =>
    client.query(
      `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id, created_at)
       values ($1, $2, $3, 'ZAR', $4, $5)`,
      [bookingId, type, cents, randomUUID(), at],
    );
  /** The row that sends a refund or a payout. Every try changes updated_at, so only a sent row tells the day. */
  const queue = (table: 'booking_refunds' | 'payouts', cents: number, status: 'pending' | 'sent' | 'failed') =>
    client.query(
      `insert into ${table} (booking_id, amount_cents, currency, idempotency_key, status,
         provider_operation_id, last_error, updated_at${table === 'payouts' ? '' : ', requested_by'})
       values ($1, $2, 'ZAR', $3, $4, $5, $6, $7${table === 'payouts' ? '' : ', $8'})`,
      [bookingId, cents, `${table === 'payouts' ? 'payout' : 'refund'}:${bookingId}`, status,
        status === 'sent' ? randomUUID() : null, status === 'failed' ? 'Fixture' : null,
        sentAt, ...(table === 'payouts' ? [] : [clientId])],
    );
  const atProvider = (type: ProviderTransaction['type'], cents: number, at: string, reference: string = bookingId) =>
    provider.injectTransaction({ id: randomUUID(), reference, type, at, amount: { cents, currency: 'ZAR' } });
  const check = async (period: TransactionRange) =>
    compareTransactions(await repo.ledgerEntries(period), await provider.listTransactions(period));

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  beforeEach(async () => {
    provider = new FakePaymentProvider('test-provider-key');
    await client.query('begin');
    for (const [id, column] of [[clientId, 'is_client'], [workerId, 'is_worker']] as const) {
      await client.query(
        `insert into users (id, phone, first_name, surname, date_of_birth, ${column}) values ($1, $2, 'Pat', 'Test', '1990-01-01', true)`,
        [id, `test:${id}`],
      );
    }
    await client.query("insert into users (id, phone, admin_level) values ($1, $2, 'finance')", [financeId, `test:${financeId}`]);
    await client.query('insert into categories (id, name) values ($1, $2)', [categoryId, `Reconciliation ${categoryId}`]);
    await client.query(
      `insert into offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
      [offeringId, workerId, categoryId],
    );
    const jobId = randomUUID();
    const applicationId = randomUUID();
    await client.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, currency, status)
       values ($1, $2, $3, 'Reconciliation', 'Fixture', now() + interval '1 day', 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'ZAR', 'open')`,
      [jobId, clientId, categoryId],
    );
    await client.query('insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
      [applicationId, jobId, workerId, offeringId]);
    await client.query(
      `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
       select $1, id, $2, client_id, $3, price_cents, 1500, currency, 'awaiting_payment', starts_at from jobs where id = $4`,
      [bookingId, applicationId, workerId, jobId],
    );
    await append('hold', 11500, heldAt);
    await client.query("update bookings set status = 'funded' where id = $1", [bookingId]);
    atProvider('charge', 11500, heldAt);
  });
  afterEach(() => client.query('rollback'));

  test.each([
    ['refund', 'booking_refunds', 'refund'],
    ['release', 'payouts', 'payout'],
  ] as const)('a %s sent the next day counts on the day it was sent', async (type, table, providerType) => {
    await append(type, 4000, writtenAt);
    await queue(table, 4000, 'sent');
    atProvider(providerType, 4000, sentAt);

    expect(await check(day1)).toEqual({ checked: 0, differences: [] });
    expect(await check(day2)).toEqual({ checked: 1, differences: [] });
  });

  test.each(['pending', 'failed'] as const)(
    'a %s refund and payout count on the day of their ledger rows',
    async (status) => {
      await append('refund', 3000, writtenAt);
      await append('release', 7000, writtenAt);
      await queue('booking_refunds', 3000, status);
      await queue('payouts', 7000, status);

      const { differences } = await check(day1);
      expect(differences.map(({ kind, ledgerCents }) => [kind, ledgerCents]).sort()).toEqual(
        [['missing_at_provider', 3000], ['missing_at_provider', 7000]],
      );
      expect(await check(day2)).toEqual({ checked: 0, differences: [] });
    },
  );

  /** A payment that funded nothing, as the webhook keeps it and the sweep leaves it. */
  const late = async (status: 'pending' | 'sent' | 'failed', updatedAt: string, reference: string = bookingId) => {
    await client.query(
      `insert into unmatched_charges (provider_event_id, reference, booking_id, amount_cents, currency, reason,
         status, provider_operation_id, last_error, created_at, updated_at)
       values ($1, $2, $3, 900, 'ZAR', $4, $5, $6, $7, $8, $9)`,
      [randomUUID(), reference, reference === bookingId ? bookingId : null,
        reference === bookingId ? 'duplicate_charge' : 'unknown_booking', status,
        status === 'sent' ? randomUUID() : null, status === 'failed' ? 'Fixture' : null, writtenAt, updatedAt],
    );
    atProvider('charge', 900, writtenAt, reference);
  };

  test.each([bookingId, 'not-a-booking'])(
    'a late payment to %s and its refund on the same day agree',
    async (reference) => {
      await late('sent', writtenAt, reference);
      atProvider('refund', 900, writtenAt, reference);

      expect(await check(day1)).toEqual({ checked: 2, differences: [] });
    },
  );

  test('the refund of a late payment counts on the day it was sent', async () => {
    await late('sent', sentAt);
    atProvider('refund', 900, sentAt);

    expect(await check(day1)).toEqual({ checked: 1, differences: [] });
    expect(await check(day2)).toEqual({ checked: 1, differences: [] });
  });

  test.each([
    ['pending', bookingId],
    ['failed', bookingId],
    ['failed', 'not-a-booking'],
  ] as const)('a %s refund of a late payment to %s is missing on the first day', async (status, reference) => {
    await late(status, sentAt, reference);

    expect((await check(day1)).differences).toEqual([
      { kind: 'missing_at_provider', reference, ledgerCents: 900, providerCents: null, currency: 'ZAR' },
    ]);
    expect(await check(day2)).toEqual({ checked: 0, differences: [] });
  });

  test('a hold counts on the day of its ledger row', async () => {
    expect(await check(before)).toEqual({ checked: 1, differences: [] });
    expect(await check(day1)).toEqual({ checked: 0, differences: [] });
  });

  test('two refunds of one booking that are both missing are both saved', async () => {
    await append('refund', 3000, writtenAt);
    await append('refund', 2000, writtenAt);
    const { checked, differences } = await check(day1);
    // latest() returns the run of the latest period, and other suites save runs in 2099.
    const period = { from: '9999-01-01T00:00:00.000Z', to: '9999-01-02T00:00:00.000Z' };
    await repo.replace({
      period, checked, differences, status: 'differences', startedAt: sentAt, finishedAt: sentAt,
    });

    const latest = await repo.latest(financeId);
    expect(latest.differences.map(({ kind, ledgerCents }) => [kind, ledgerCents]).sort()).toEqual(
      [['missing_at_provider', 2000], ['missing_at_provider', 3000]],
    );
  });
});
