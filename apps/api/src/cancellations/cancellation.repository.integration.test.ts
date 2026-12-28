import { randomUUID } from 'node:crypto';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { PostgresLedgerRepository } from '../ledger/ledger.repository.postgres';
import { PayoutDispatcher } from '../payouts/dispatcher';
import { PostgresCancellationRepository } from './cancellation.repository.postgres';
import { RefundDispatcher } from './refund-dispatcher';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)('cancelling a funded booking (jeeker_system)', () => {
  const owner = new Client({ connectionString: url });
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, systemDb);
  const provider = new FakePaymentProvider(randomUUID());
  const repository = new PostgresCancellationRepository(systemDb, new PostgresLedgerRepository(systemDb));
  const refund = vi.spyOn(provider, 'refund');
  const clientId = randomUUID();
  const categoryId = randomUUID();
  const total = 11500;

  beforeAll(async () => {
    await owner.connect();
    await owner.query('insert into users (id, phone, is_client) values ($1, $2, true)', [clientId, `test:${clientId}`]);
    await owner.query('insert into categories (id, name) values ($1, $2)', [categoryId, `Cancel test ${categoryId}`]);
  });

  afterAll(async () => {
    // Keep fixtures with append-only ledger rows in the test database.
    await Promise.all([owner.end(), db.end(), systemDb.end()]);
  });

  /** A funded booking whose job starts in `hours` hours, with its checkout hold at the provider. */
  async function seed(hours: number) {
    const [workerId, offeringId, jobId, applicationId, bookingId] = Array.from({ length: 5 }, () => randomUUID());
    await owner.query('insert into users (id, phone, is_worker) values ($1, $2, true)', [workerId, `test:${workerId}`]);
    await owner.query(
      `insert into offerings (id, worker_id, category_id, base_location)
       values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
      [offeringId, workerId, categoryId],
    );
    await owner.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       values ($1, $2, $3, 'Cancel test job', 'Fixture', now() + make_interval(hours => $4),
               'SRID=4326;POINT(18.42 -33.92)', 'Fixture', 10000, 'open')`,
      [jobId, clientId, categoryId, hours],
    );
    await owner.query('insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
      [applicationId, jobId, workerId, offeringId]);
    await owner.query(
      `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
       select $1, id, $2, client_id, $3, price_cents, 1500, currency, starts_at from jobs where id = $4`,
      [bookingId, applicationId, workerId, jobId],
    );
    await owner.query(
      `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
       values ($1, 'hold', $2, 'ZAR', $3)`, [bookingId, total, `hold:${bookingId}`]);
    await owner.query("update bookings set status = 'funded', funded_at = now() - interval '1 hour' where id = $1", [bookingId]);
    await owner.query("update applications set status = 'hired' where id = $1", [applicationId]);
    await owner.query("update jobs set status = 'filled' where id = $1", [jobId]);
    await provider.createCheckout({
      reference: bookingId!, amount: { cents: total, currency: 'ZAR' }, idempotencyKey: `checkout:${bookingId}`,
    });
    return { workerId: workerId!, offeringId: offeringId!, jobId: jobId!, applicationId: applicationId!, bookingId: bookingId! };
  }

  async function state({ bookingId, jobId, applicationId, offeringId, workerId }: Awaited<ReturnType<typeof seed>>) {
    const one = async (sql: string, params: unknown[]) => (await owner.query(sql, params)).rows;
    return {
      booking: (await one('select status from bookings where id = $1', [bookingId]))[0].status as string,
      job: (await one('select status from jobs where id = $1', [jobId]))[0].status as string,
      application: (await one('select status from applications where id = $1', [applicationId]))[0].status as string,
      cancellations: (await one('select cancellations from offerings where id = $1', [offeringId]))[0].cancellations as number,
      ledger: (await one(
        "select type::text, amount_cents::int, provider_event_id from ledger_entries where booking_id = $1 and type <> 'hold' order by type",
        [bookingId])) as { type: string; amount_cents: number; provider_event_id: string }[],
      refunds: await one('select amount_cents::int, status, requested_by, idempotency_key from booking_refunds where booking_id = $1', [bookingId]),
      payouts: await one('select amount_cents::int, status, idempotency_key from payouts where booking_id = $1', [bookingId]),
      notices: await one('select user_id, kind, path from notifications where path = $1', [`/bookings/${bookingId}`]),
      workerId,
    };
  }

  test('a late client cancellation settles the ledger, queues both sends and refunds once', async () => {
    const fixture = await seed(1);
    const { bookingId } = fixture;
    refund.mockClear();

    const outcome = await repository.cancel({ bookingId, userId: clientId, refundCents: 5750, now: Date.now() });
    expect(outcome).toEqual({
      cancellation: { refund_cents: 5750, worker_cents: 5000, platform_cents: 750, currency: 'ZAR', cancelled_by: 'client' },
    });
    const after = await state(fixture);
    expect(after).toMatchObject({ booking: 'refunded', job: 'cancelled', application: 'hired', cancellations: 0 });
    expect(after.ledger).toEqual([
      { type: 'fee', amount_cents: 750, provider_event_id: `fee:${bookingId}` },
      { type: 'refund', amount_cents: 5750, provider_event_id: `refund:${bookingId}` },
      { type: 'release', amount_cents: 5000, provider_event_id: `release:${bookingId}` },
    ]);
    expect(after.ledger.reduce((sum, row) => sum + row.amount_cents, 0)).toBe(total);
    expect(after.refunds).toEqual([
      { amount_cents: 5750, status: 'pending', requested_by: clientId, idempotency_key: `refund:${bookingId}` },
    ]);
    expect(after.payouts).toEqual([{ amount_cents: 5000, status: 'pending', idempotency_key: `payout:${bookingId}` }]);
    expect(after.notices).toEqual([{ user_id: fixture.workerId, kind: 'cancellation', path: `/bookings/${bookingId}` }]);

    // The second request loses to the first, and sending twice reaches the provider once.
    expect(await repository.cancel({ bookingId, userId: fixture.workerId, refundCents: total, now: Date.now() })).toBe('not_cancellable');
    const refunds = new RefundDispatcher(systemDb, provider);
    await Promise.all([refunds.dispatch(bookingId), refunds.dispatch(bookingId)]);
    await refunds.dispatch(bookingId);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith({
      amount: { cents: 5750, currency: 'ZAR' }, reference: bookingId, idempotencyKey: `refund:${bookingId}`,
    });
    await new PayoutDispatcher(systemDb, provider, { mode: 'test' }).dispatch(bookingId);
    const sent = await state(fixture);
    expect(sent.refunds[0]).toMatchObject({ status: 'sent' });
    expect(sent.payouts[0]).toMatchObject({ status: 'sent' });
  });

  test('a worker cancelling late refunds in full, reopens the job and counts against the offering', async () => {
    const fixture = await seed(5);
    const outcome = await repository.cancel({
      bookingId: fixture.bookingId, userId: fixture.workerId, refundCents: total, now: Date.now(),
    });
    expect(outcome).toEqual({
      cancellation: { refund_cents: total, worker_cents: 0, platform_cents: 0, currency: 'ZAR', cancelled_by: 'worker' },
    });
    const after = await state(fixture);
    expect(after).toMatchObject({ booking: 'refunded', job: 'open', application: 'withdrawn', cancellations: 1 });
    expect(after.ledger).toEqual([{ type: 'refund', amount_cents: total, provider_event_id: `refund:${fixture.bookingId}` }]);
    expect(after.payouts).toEqual([]);
    expect(after.notices).toEqual([{ user_id: clientId, kind: 'cancellation', path: `/bookings/${fixture.bookingId}` }]);
  });

  test('a worker cancelling with plenty of notice reopens the job without a mark', async () => {
    const fixture = await seed(72);
    await repository.cancel({ bookingId: fixture.bookingId, userId: fixture.workerId, refundCents: total, now: Date.now() });
    expect(await state(fixture)).toMatchObject({ booking: 'refunded', job: 'open', application: 'withdrawn', cancellations: 0 });
    const jobs = new PostgresJobRepository(db);
    expect(await jobs.detail(clientId, fixture.jobId)).toMatchObject({ has_booking: false });
    const input = { price_cents: 12000, starts_at: new Date(Date.now() + 73 * 3_600_000).toISOString() };
    expect(await jobs.updateOwn(clientId, fixture.jobId, input)).toMatchObject(input);
    expect(await jobs.cancelOwn(clientId, fixture.jobId)).toMatchObject({ status: 'cancelled' });
  });

  test('a stale refund or a started job changes nothing', async () => {
    const fixture = await seed(1);
    const before = await state(fixture);
    const stale = await repository.cancel({ bookingId: fixture.bookingId, userId: clientId, refundCents: total, now: Date.now() });
    expect(stale).toMatchObject({ quote: { refund_cents: 5750, worker_cents: 5000, platform_cents: 750, currency: 'ZAR' } });
    const started = await repository.cancel({
      bookingId: fixture.bookingId, userId: clientId, refundCents: 5750, now: Date.now() + 2 * 3_600_000,
    });
    expect(started).toBe('not_cancellable');
    const stranger = await repository.cancel({ bookingId: fixture.bookingId, userId: randomUUID(), refundCents: total, now: Date.now() });
    expect(stranger).toBe('not_cancellable');
    expect(await state(fixture)).toEqual(before);
  });

  test('concurrent cancellations settle once', async () => {
    const fixture = await seed(72);
    const results = await Promise.all([
      repository.cancel({ bookingId: fixture.bookingId, userId: clientId, refundCents: total, now: Date.now() }),
      repository.cancel({ bookingId: fixture.bookingId, userId: fixture.workerId, refundCents: total, now: Date.now() }),
    ]);
    expect(results.filter((result) => typeof result !== 'string' && 'cancellation' in result)).toHaveLength(1);
    expect(results).toContain('not_cancellable');
    const after = await state(fixture);
    expect(after.ledger).toHaveLength(1);
    expect(after.refunds).toHaveLength(1);
  });
});
