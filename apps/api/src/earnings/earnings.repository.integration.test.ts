import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createDb, createSystemDb } from '../db';
import { PostgresLedgerRepository } from '../ledger/ledger.repository.postgres';
import { toEarnings } from './earnings';
import { PostgresEarningsRepository } from './earnings.repository.postgres';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)('PostgresEarningsRepository (jeeker_app, RLS on)', () => {
  const owner = new Client({ connectionString: url });
  const system = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, system);
  const ledger = new PostgresLedgerRepository(system);
  const repo = new PostgresEarningsRepository(db);
  const [clientId, workerId, otherWorkerId, categoryId, offeringId, otherOfferingId] = Array.from(
    { length: 6 }, () => randomUUID(),
  ) as [string, string, string, string, string, string];
  const price = 10000;
  const fee = 1500;
  const ids = {
    held: randomUUID(), paid: randomUUID(), refunded: randomUUID(), split: randomUUID(), unsent: randomUUID(), other: randomUUID(),
  };

  async function book(id: string, worker: string, offering: string) {
    const jobId = randomUUID();
    const applicationId = randomUUID();
    await owner.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, currency, status)
       values ($1, $2, $3, $4, 'Fixture', now() + interval '1 day', 'SRID=4326;POINT(18.42 -33.92)', 'Fixture', $5, 'ZAR', 'open')`,
      [jobId, clientId, categoryId, `Earnings ${id.slice(0, 8)}`, price],
    );
    await owner.query('insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
      [applicationId, jobId, worker, offering]);
    await owner.query(
      `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, status, original_starts_at)
       select $1, id, $2, client_id, $3, price_cents, $4, currency, 'awaiting_payment', starts_at from jobs where id = $5`,
      [id, applicationId, worker, fee, jobId],
    );
  }
  const append = (bookingId: string, type: 'hold' | 'release' | 'fee' | 'refund', amountCents: number) =>
    ledger.append({ bookingId, type, amountCents, currency: 'ZAR', providerEventId: randomUUID() });
  const setStatus = (id: string, status: string) =>
    owner.query('update bookings set status = $2 where id = $1', [id, status]);

  beforeAll(async () => {
    await owner.connect();
    for (const [id, column] of [[clientId, 'is_client'], [workerId, 'is_worker'], [otherWorkerId, 'is_worker']] as const) {
      await owner.query(`insert into users (id, phone, first_name, surname, date_of_birth, ${column}) values ($1, $2, $3, 'Test', '1990-01-01', true)`, [id, `test:${id}`, id === clientId ? 'Sam' : 'Pat']);
    }
    await owner.query('insert into categories (id, name) values ($1, $2)', [categoryId, `Earnings test ${categoryId}`]);
    for (const [offering, worker] of [[offeringId, workerId], [otherOfferingId, otherWorkerId]]) {
      await owner.query(
        `insert into offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
        [offering, worker, categoryId],
      );
    }
    for (const [id, worker, offering] of [
      [ids.held, workerId, offeringId], [ids.paid, workerId, offeringId], [ids.refunded, workerId, offeringId],
      [ids.split, workerId, offeringId], [ids.unsent, workerId, offeringId], [ids.other, otherWorkerId, otherOfferingId],
    ] as const) {
      await book(id, worker, offering);
      expect(await append(id, 'hold', price + fee)).toBe('written');
      await setStatus(id, 'funded');
    }
    // paid: released to the worker, fee taken
    await append(ids.paid, 'release', price);
    await append(ids.paid, 'fee', fee);
    await setStatus(ids.paid, 'completed');
    // refunded in full
    await append(ids.refunded, 'refund', price + fee);
    await setStatus(ids.refunded, 'refunded');
    // split by a dispute
    await append(ids.split, 'refund', 3000);
    await append(ids.split, 'release', 7000);
    await append(ids.split, 'fee', 1500);
    await setStatus(ids.split, 'refunded');
    // released, with no payout row
    await append(ids.unsent, 'release', price);
    await append(ids.unsent, 'fee', fee);
    await setStatus(ids.unsent, 'completed');
    // The payouts of the two releases above
    await owner.query(
      `insert into payouts (booking_id, amount_cents, currency, idempotency_key, status, provider_operation_id)
       values ($1, $2, 'ZAR', $3, 'sent', $4)`,
      [ids.paid, price, `payout:${ids.paid}`, randomUUID()],
    );
    await owner.query(
      `insert into payouts (booking_id, amount_cents, currency, idempotency_key) values ($1, 7000, 'ZAR', $2)`,
      [ids.split, `payout:${ids.split}`],
    );
  });

  afterAll(async () => {
    // Ledger rows are append-only and the fixtures stay in the test database.
    await Promise.all([owner.end(), db.end(), system.end()]);
  });

  test('the totals equal the worker\'s ledger sums', async () => {
    const sums = await owner.query<{ release: string; held: string }>(
      `select coalesce(sum(amount_cents) filter (where type = 'release'), 0) as release,
              coalesce(sum(amount_cents) filter (where type = 'hold'), 0)
                - coalesce(sum(amount_cents) filter (where type in ('release', 'fee', 'refund')), 0) as held
         from ledger_entries l join bookings b on b.id = l.booking_id where b.worker_id = $1`,
      [workerId],
    );
    const earnings = toEarnings(await repo.forWorker(workerId));
    expect(earnings.paid_cents + earnings.on_its_way_cents).toBe(Number(sums.rows[0]!.release));
    expect(earnings.paid_cents).toBe(price);
    expect(earnings.on_its_way_cents).toBe(7000 + price);
    // The ledger still holds the held booking's client fee, which is not the worker's money.
    expect(Number(sums.rows[0]!.held)).toBe(price + fee);
    expect(earnings.held_cents).toBe(price);
    expect(earnings.bookings.map((row) => row.booking_id).sort())
      .toEqual([ids.held, ids.paid, ids.refunded, ids.split, ids.unsent].sort());
    expect(earnings.bookings.find((row) => row.booking_id === ids.held)).toMatchObject({
      status: 'held', held_cents: price, paid_cents: 0, client_first_name: 'Sam',
    });
    expect(earnings.bookings.find((row) => row.booking_id === ids.paid)).toMatchObject({ status: 'paid', paid_cents: price, held_cents: 0 });
    expect(earnings.bookings.find((row) => row.booking_id === ids.refunded)).toMatchObject({ status: 'refunded', paid_cents: 0, held_cents: 0 });
    expect(earnings.bookings.find((row) => row.booking_id === ids.split)).toMatchObject({
      status: 'on_its_way', paid_cents: 0, on_its_way_cents: 7000, held_cents: 0,
    });
    expect(earnings.bookings.find((row) => row.booking_id === ids.unsent)).toMatchObject({
      status: 'on_its_way', paid_cents: 0, on_its_way_cents: price, held_cents: 0,
    });
  });

  test('a failed payout shows as failed, and its amount stays on its way', async () => {
    const split = (await repo.forWorker(workerId)).find((row) => row.bookingId === ids.split);
    expect(split!.payoutStatus).toBe('pending');
    await owner.query(`update payouts set status = 'failed', last_error = 'Fixture' where booking_id = $1`, [ids.split]);
    const earnings = toEarnings(await repo.forWorker(workerId));
    expect(earnings).toMatchObject({ paid_cents: price, on_its_way_cents: 7000 + price });
    expect(earnings.bookings.find((row) => row.booking_id === ids.split)).toMatchObject({
      status: 'payout_failed', paid_cents: 0, on_its_way_cents: 7000,
    });
  });

  test('another worker sees only their own bookings, and a client sees none', async () => {
    expect((await repo.forWorker(otherWorkerId)).map((row) => row.bookingId)).toEqual([ids.other]);
    expect(await repo.forWorker(clientId)).toEqual([]);
  });
});
