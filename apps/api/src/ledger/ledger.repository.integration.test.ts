import { randomUUID } from 'node:crypto';

import { AUTO_RELEASE_HOURS, FEE_RATE_BPS, ledgerBalanceCents } from '@jeeker/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createDb, createSystemDb } from '../db';
import { PostgresLedgerRepository } from './ledger.repository.postgres';

const url = process.env.TEST_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;

describe.skipIf(!url || !systemUrl)('PostgresLedgerRepository (jeeker_system)', () => {
  const owner = new Client({ connectionString: url });
  const system = createSystemDb(systemUrl!);
  const app = appUrl ? createDb(appUrl) : undefined;
  const repo = new PostgresLedgerRepository(system);
  const bookingId = randomUUID();
  const clientId = randomUUID();
  const workerId = randomUUID();
  const price = 10000;
  const fee = 1500;
  const hold = {
    bookingId,
    type: 'hold',
    amountCents: price + fee,
    currency: 'ZAR',
    providerEventId: randomUUID(),
  } as const;

  beforeAll(async () => {
    const categoryId = randomUUID();
    const offeringId = randomUUID();
    const jobId = randomUUID();
    const applicationId = randomUUID();

    await owner.connect();
    await owner.query('begin');
    try {
      await owner.query(
        `insert into users (id, phone, is_client, is_worker)
         values ($1, $2, true, false), ($3, $4, false, true)`,
        [clientId, `test:${clientId}`, workerId, `test:${workerId}`],
      );
      await owner.query('insert into categories (id, name) values ($1, $2)', [
        categoryId,
        `Ledger test ${categoryId}`,
      ]);
      await owner.query(
        `insert into offerings (id, worker_id, category_id, base_location)
         values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
        [offeringId, workerId, categoryId],
      );
      await owner.query(
        `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, currency, status)
         values ($1, $2, $3, 'Ledger test job', 'Fixture', now() + interval '1 day',
                 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', $4, $5, 'open')`,
        [jobId, clientId, categoryId, price, hold.currency],
      );
      await owner.query(
        'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
        [applicationId, jobId, workerId, offeringId],
      );
      await owner.query(
        `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
         select $1, id, $2, client_id, $3, price_cents, $4, currency, 'awaiting_payment', starts_at
         from jobs where id = $5`,
        [bookingId, applicationId, workerId, fee, jobId],
      );
      await owner.query('commit');
    } catch (error) {
      await owner.query('rollback');
      throw error;
    }
  });

  afterAll(async () => {
    // The append-only hold and its fixture records stay in the test database.
    await Promise.all([owner.end(), system.end(), app?.end()]);
  });

  test('the database money settings match the shared constants', async () => {
    const result = await owner.query<{ fee_rate_bps: number; auto_release_hours: number }>(
      'select fee_rate_bps, auto_release_hours from public.money_config',
    );
    expect(result.rows).toEqual([{ fee_rate_bps: FEE_RATE_BPS, auto_release_hours: AUTO_RELEASE_HOURS }]);
  });

  test.skipIf(!appUrl)('the app role cannot append even with its system flag on', async () => {
    await expect(
      app!.asSystem((tx) =>
        tx.query(
          `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
       values ($1, 'hold', $2, $3, $4)`,
          [bookingId, hold.amountCents, hold.currency, randomUUID()],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  test('the database refuses a hold in the wrong currency', async () => {
    await expect(
      repo.append({ ...hold, currency: 'USD', providerEventId: randomUUID() }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  test('an append joins its caller transaction and rolls back with it', async () => {
    const rollback = new Error('Roll back the outer transaction');
    await expect(
      system.transaction(async (tx) => {
        expect(await repo.append(hold, tx)).toBe('written');
        expect(await repo.append(hold, tx)).toBe('replayed');
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    expect(await repo.entries(bookingId)).toEqual([]);
  });

  test('a hold blocks concurrent unpaid cancellation before it commits', async () => {
    await owner.query('begin');
    try {
      await owner.query(
        `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
         values ($1, 'hold', $2, $3, $4)`,
        [bookingId, hold.amountCents, hold.currency, hold.providerEventId],
      );
      await expect(
        system.transaction(async (tx) => {
          await tx.query("set local lock_timeout = '250ms'");
          return tx.query("update bookings set status = 'cancelled' where id = $1", [bookingId]);
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await owner.query('rollback');
    }
  });

  test('a verified hold funds a booking and retries leave one ledger row', async () => {
    // Take the cancellation snapshot before another transaction records the hold.
    // A stale repeatable-read cancellation must retry against the new booking version.
    await owner.query('begin isolation level repeatable read');
    try {
      await owner.query('select id from bookings where id = $1', [bookingId]);
      expect(await repo.append(hold)).toBe('written');
      await expect(
        owner.query("update bookings set status = 'cancelled' where id = $1", [bookingId]),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await owner.query('rollback');
    }
    const result = await system.transaction((tx) =>
      tx.query(
        "update bookings set status = 'funded', funded_at = now() where id = $1 returning status",
        [bookingId],
      ),
    );
    expect(result.rows).toEqual([{ status: 'funded' }]);

    expect(await repo.append(hold)).toBe('replayed');
    expect(await repo.append({ ...hold, providerEventId: randomUUID() })).toBe('conflict');
    expect(await repo.append({ ...hold, amountCents: hold.amountCents + 1 })).toBe('conflict');
    expect(await repo.append({ ...hold, currency: 'USD' })).toBe('conflict');

    const entries = await repo.entries(bookingId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      booking_id: bookingId,
      type: 'hold',
      amount_cents: hold.amountCents,
      currency: hold.currency,
    });
    expect(entries.reduce((sum, entry) => sum + entry.amount_cents, 0)).toBe(price + fee);
    expect(ledgerBalanceCents(entries)).toBe(price + fee);
  });

  test('a hold replay waits on the booking lock before checking the event', async () => {
    await owner.query('begin');
    try {
      await owner.query('select id from bookings where id = $1 for update', [bookingId]);
      await expect(
        system.transaction(async (tx) => {
          await tx.query("set local lock_timeout = '250ms'");
          return repo.append(hold, tx);
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await owner.query('rollback');
    }
    expect(await repo.append(hold)).toBe('replayed');
  });

  test('retried release, fee and refund rows are replayed, never written twice', async () => {
    // Runs after the verified hold test.
    for (const type of ['release', 'fee', 'refund'] as const) {
      const entry = { ...hold, type, amountCents: 100, providerEventId: `${type}:${randomUUID()}` };
      expect(await repo.append(entry)).toBe('written');
      expect(await repo.append(entry)).toBe('replayed');
    }
    expect(
      await repo.append({
        ...hold,
        type: 'refund',
        amountCents: 100,
        providerEventId: randomUUID(),
      }),
    ).toBe('written');
    const types = (await repo.entries(hold.bookingId)).map((entry) => entry.type).sort();
    expect(types).toEqual(['fee', 'hold', 'refund', 'refund', 'release']);
  });
  test('concurrent retries at the hold limit write exactly one refund', async () => {
    // The previous test paid out four 100-cent entries.
    const entry = {
      ...hold,
      type: 'refund',
      amountCents: hold.amountCents - 400,
      providerEventId: randomUUID(),
    } as const;
    const write = system.transaction(async (tx) => {
      const result = await repo.append(entry, tx);
      await tx.query('select pg_sleep(0.1)');
      return result;
    });
    const results = await Promise.all([write, repo.append(entry)]);
    expect(results.sort()).toEqual(['replayed', 'written']);
    expect(ledgerBalanceCents(await repo.entries(bookingId))).toBe(0);
  });
});
