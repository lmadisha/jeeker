import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { RefundDispatcher } from '../cancellations/refund-dispatcher';
import { createDb, createSystemDb, type SystemDb, type Tx } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { createApiServer } from '../server';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)('payment webhook (jeeker_system)', () => {
  const owner = new Client({ connectionString: url });
  const systemDb = createSystemDb(systemUrl!);
  const app = createDb(appUrl!, systemDb);
  const paymentProvider = new FakePaymentProvider(randomUUID());
  const server = createApiServer({ paymentProvider, systemDb });

  const clientId = randomUUID();
  const categoryId = randomUUID();
  const workers = Array.from({ length: 2 }, () => ({
    id: randomUUID(),
    offeringId: randomUUID(),
  }));
  const price = 10000;
  const fee = 1500;
  const amount = { cents: price + fee, currency: 'ZAR' } as const;

  beforeAll(async () => {
    await owner.connect();
    await owner.query('insert into users (id, phone, is_client) values ($1, $2, true)', [
      clientId,
      `test:${clientId}`,
    ]);
    await owner.query('insert into categories (id, name) values ($1, $2)', [
      categoryId,
      `Webhook test ${categoryId}`,
    ]);
    for (const { id, offeringId } of workers) {
      await owner.query('insert into users (id, phone, is_worker) values ($1, $2, true)', [
        id,
        `test:${id}`,
      ]);
      await owner.query(
        `insert into offerings (id, worker_id, category_id, base_location)
         values ($1, $2, $3, 'SRID=4326;POINT(18.42 -33.92)')`,
        [offeringId, id, categoryId],
      );
    }
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  afterAll(async () => {
    // Keep fixtures with append-only ledger rows in the test database.
    if (server.listening) {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    }
    await Promise.all([owner.end(), app.end(), systemDb.end()]);
  });

  async function seedBooking(status: 'awaiting_payment' | 'cancelled' = 'awaiting_payment') {
    const bookingId = randomUUID();
    const jobId = randomUUID();
    const applicationIds = workers.map(() => randomUUID());
    await owner.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at,
                         location, address, price_cents, currency, status, workers_needed)
       values ($1, $2, $3, 'Webhook test job', 'Fixture', now() + interval '1 day',
               'SRID=4326;POINT(18.42 -33.92)', 'Fixture', $4, $5, 'open', 2)`,
      [jobId, clientId, categoryId, price, amount.currency],
    );
    for (const [index, { id, offeringId }] of workers.entries()) {
      await owner.query(
        'insert into applications (id, job_id, worker_id, offering_id) values ($1, $2, $3, $4)',
        [applicationIds[index], jobId, id, offeringId],
      );
    }
    await owner.query(
      `insert into bookings (id, job_id, application_id, client_id, worker_id, price_cents,
                             fee_cents, currency, status, original_starts_at)
       select $1, id, $2, client_id, $3, price_cents, $4, currency, $5, starts_at
       from jobs where id = $6`,
      [bookingId, applicationIds[0], workers[0]!.id, fee, status, jobId],
    );

    const event: ProviderEvent = {
      id: randomUUID(),
      type: 'CHARGE_SUCCEEDED',
      reference: bookingId,
      amount,
    };

    return { bookingId, jobId, applicationIds, event };
  }

  async function snapshot({ bookingId, jobId }: Awaited<ReturnType<typeof seedBooking>>) {
    return app.asUser(clientId, async (tx) => {
      const booking = await tx.query(
        'select status, funded_at from public.bookings where id = $1',
        [bookingId],
      );
      const job = await tx.query('select status from public.jobs where id = $1', [jobId]);
      const applications = await tx.query(
        'select id, status from public.applications where job_id = $1 order by id',
        [jobId],
      );
      const entries = await tx.query(
        `select id, type, amount_cents, currency, provider_event_id, created_at
         from public.ledger_entries where booking_id = $1 order by id`,
        [bookingId],
      );
      return {
        booking: booking.rows[0],
        job: job.rows[0],
        applications: applications.rows,
        entries: entries.rows,
      };
    });
  }

  /** The payments kept for paying back that carry one of these charge ids. */
  async function kept(...eventIds: string[]) {
    const { rows } = await owner.query(
      `select provider_event_id, reference, booking_id, amount_cents, currency, reason, idempotency_key, status
       from unmatched_charges where provider_event_id = any($1) order by provider_event_id`,
      [eventIds],
    );
    return rows;
  }

  function keptRow(event: ProviderEvent, reason: string, bookingId: string | null = event.reference) {
    return {
      provider_event_id: event.id,
      reference: event.reference,
      booking_id: bookingId,
      amount_cents: String(event.amount.cents),
      currency: event.amount.currency,
      reason,
      idempotency_key: `refund-unmatched:${event.id}`,
      status: 'pending',
    };
  }

  /** Delivers the messages at the same moment and counts the alarms they raise. */
  async function together(events: ProviderEvent[]) {
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const results = await Promise.all(events.map((event) => deliver(event)));
      expect(results).toEqual(events.map(() => ({ status: 200, body: '' })));
      return alarm.mock.calls.map((call) => call[1]);
    } finally {
      alarm.mockRestore();
    }
  }

  /** The system database, but the first query that matches fails. */
  function failingOnce(matches: (sql: string, params?: unknown[]) => boolean): SystemDb {
    let failed = false;
    return {
      transaction: (run) =>
        systemDb.transaction((tx) =>
          run({
            query: ((sql: string, params?: unknown[]) => {
              if (failed || !matches(sql, params)) return tx.query(sql, params);
              failed = true;
              return Promise.reject(new Error('the database is away'));
            }) as Tx['query'],
          }),
        ),
    };
  }

  async function deliver(event: ProviderEvent, valid = true, target = server) {
    const { port } = target.address() as AddressInfo;
    const body = JSON.stringify(event);
    const headers = paymentProvider.signMessage(Buffer.from(valid ? body : body + ' '));
    const response = await fetch(`http://127.0.0.1:${port}/v1/webhooks/payments`, {
      method: 'POST',
      headers,
      body,
    });
    return { status: response.status, body: await response.text() };
  }

  function expectFunded(
    state: Awaited<ReturnType<typeof snapshot>>,
    { applicationIds, event }: Awaited<ReturnType<typeof seedBooking>>,
  ) {
    expect(state.booking).toEqual({ status: 'funded', funded_at: expect.any(Date) });
    expect(state.job).toEqual({ status: 'filled' });
    expect(state.applications).toHaveLength(2);
    expect(state.applications).toEqual(
      expect.arrayContaining([
        { id: applicationIds[0], status: 'hired' },
        { id: applicationIds[1], status: 'pending' },
      ]),
    );
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]).toMatchObject({
      type: 'hold',
      amount_cents: String(price + fee),
      currency: amount.currency,
      provider_event_id: event.id,
    });
  }

  test('funds a signed charge and leaves all records unchanged on replay', async () => {
    const booking = await seedBooking();
    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    const funded = await snapshot(booking);
    expectFunded(funded, booking);
    const history = new PostgresJobRepository(app);
    expect(await history.listApplications(workers[0]!.id)).toEqual([{
      id: booking.applicationIds[0], status: 'hired', booking_id: booking.bookingId,
      created_at: expect.any(String), note: null,
      job: { id: booking.jobId, title: 'Webhook test job', starts_at: expect.any(String), area: null },
    }]);
    expect(await history.withdrawApplication(workers[0]!.id, booking.applicationIds[0]!)).toBe('already_hired');
    expect(await history.listApplications(workers[1]!.id)).toMatchObject([{
      id: booking.applicationIds[1], status: 'pending', job: { id: booking.jobId },
    }]);

    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    expect(await snapshot(booking)).toEqual(funded);
  });

  test('two concurrent deliveries fund the booking with one hold', async () => {
    const booking = await seedBooking();
    expect(await Promise.all([deliver(booking.event), deliver(booking.event)])).toEqual([
      { status: 200, body: '' },
      { status: 200, body: '' },
    ]);
    expectFunded(await snapshot(booking), booking);
  });

  test('rejects a bad signature without changing records', async () => {
    const booking = await seedBooking();
    const before = await snapshot(booking);
    const result = await deliver(booking.event, false);
    expect(result.status).toBe(400);
    expect(JSON.parse(result.body)).toMatchObject({ error: { code: 'invalid_payment_webhook' } });
    expect(await snapshot(booking)).toEqual(before);
  });

  test('acknowledges and alarms on a different charge after funding', async () => {
    const booking = await seedBooking();
    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    const funded = await snapshot(booking);
    expectFunded(funded, booking);
    const event = { ...booking.event, id: randomUUID() };
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(await deliver(event)).toEqual({ status: 200, body: '' });
      expect(alarm).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(alarm.mock.calls[0])).toContain(event.id);
      expect(JSON.stringify(alarm.mock.calls[0])).toContain(booking.bookingId);
      expect(await snapshot(booking)).toEqual(funded);
      expect(await kept(event.id)).toEqual([keptRow(event, 'duplicate_charge')]);
      expect(await deliver(event)).toEqual({ status: 200, body: '' });
      expect(alarm).toHaveBeenCalledTimes(1);
      expect(await kept(event.id)).toHaveLength(1);
    } finally {
      alarm.mockRestore();
    }
  });

  test.each([
    [
      'the worker withdrew',
      'update applications set status = $2 where id = $1',
      'withdrawn',
      'application',
    ],
    [
      'the client cancelled the job',
      'update jobs set status = $2 where id = $1',
      'cancelled',
      'job',
    ],
  ] as const)(
    'does not fund when %s before the charge arrived',
    async (_name, sql, value, target) => {
      const booking = await seedBooking();
      await owner.query(sql, [target === 'job' ? booking.jobId : booking.applicationIds[0], value]);
      const before = await snapshot(booking);
      const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
        expect(alarm).toHaveBeenCalledWith(
          'Payment webhook alarm',
          'ignored_not_payable',
          expect.anything(),
        );
        expect(await snapshot(booking)).toEqual(before);
        expect(await kept(booking.event.id)).toEqual([keptRow(booking.event, 'not_payable')]);
        expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
        expect(alarm).toHaveBeenCalledTimes(1);
        expect(await kept(booking.event.id)).toHaveLength(1);
      } finally {
        alarm.mockRestore();
      }
    },
  );

  test.each([
    ['cancelled booking', 'cancelled', {}, 'not_payable'],
    ['incorrect amount', 'awaiting_payment', { amount: { ...amount, cents: amount.cents - 1 } }, 'amount_mismatch'],
    ['incorrect currency', 'awaiting_payment', { amount: { ...amount, currency: 'USD' } }, 'amount_mismatch'],
    ['unknown booking', 'awaiting_payment', { reference: randomUUID() }, 'unknown_booking'],
    ['malformed reference', 'awaiting_payment', { reference: 'invalid-booking-id' }, 'unknown_booking'],
    ['failed charge', 'awaiting_payment', { type: 'CHARGE_FAILED' }, null],
  ] satisfies [string, 'awaiting_payment' | 'cancelled', Partial<ProviderEvent>, string | null][])(
    'acknowledges a %s without creating a hold or changing records',
    async (_name, status, overrides, reason) => {
      const booking = await seedBooking(status);
      const before = await snapshot(booking);
      expect(before.entries).toEqual([]);
      const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const event = { ...booking.event, ...overrides };
        const rows = reason
          ? [keptRow(event, reason, reason === 'unknown_booking' ? null : booking.bookingId)]
          : [];
        // The second message is the provider sending the same charge again: nothing new, no second alarm.
        for (let attempt = 0; attempt < 2; attempt++) {
          expect(await deliver(event)).toEqual({ status: 200, body: '' });
          expect(alarm).toHaveBeenCalledTimes(reason ? 1 : 0);
          expect(await kept(event.id)).toEqual(rows);
        }
        expect(await snapshot(booking)).toEqual(before);
      } finally {
        alarm.mockRestore();
      }
    },
  );

  test.each(['marked_done', 'completed', 'disputed', 'refunded'])(
    'after funding, a %s booking treats its own charge as a repeat and keeps another one',
    async (status) => {
      const booking = await seedBooking();
      expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
      await owner.query('begin; set local session_replication_role = replica');
      await owner.query('update bookings set status = $2 where id = $1', [booking.bookingId, status]);
      await owner.query('commit');
      const before = await snapshot(booking);
      expect(before.entries).toHaveLength(1);

      expect(await together([booking.event])).toEqual([]);
      expect(await kept(booking.event.id)).toEqual([]);

      const other = { ...booking.event, id: randomUUID() };
      expect(await together([other])).toEqual(['ignored_not_payable']);
      expect(await kept(other.id)).toEqual([keptRow(other, 'not_payable')]);
      expect(await snapshot(booking)).toEqual(before);
    },
  );

  test('alarms every time the id of a known charge comes with other data, and keeps nothing new', async () => {
    const booking = await seedBooking();
    const other = await seedBooking();
    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    const late = { ...booking.event, id: randomUUID() };
    expect(await together([late])).toEqual(['conflict']);
    const before = [await snapshot(booking), await snapshot(other)];
    const rows = await kept(booking.event.id, late.id);

    for (const event of [
      { ...booking.event, amount: { ...amount, cents: 1 } },
      { ...booking.event, reference: other.bookingId },
      { ...late, amount: { ...amount, cents: 1 } },
    ]) {
      expect(await together([event])).toEqual(['ignored_event_collision']);
      expect(await together([event])).toEqual(['ignored_event_collision']);
    }
    expect(await kept(booking.event.id, late.id)).toEqual(rows);
    expect([await snapshot(booking), await snapshot(other)]).toEqual(before);
  });

  test('a kept charge never funds its booking later', async () => {
    const booking = await seedBooking();
    const set = (status: string) =>
      owner.query('update applications set status = $2 where id = $1', [booking.applicationIds[0], status]);
    await set('withdrawn');
    expect(await together([booking.event])).toEqual(['ignored_not_payable']);
    await set('pending');
    const before = await snapshot(booking);

    expect(await together([booking.event])).toEqual([]);
    expect(await snapshot(booking)).toEqual(before);
    expect(before.entries).toEqual([]);
    expect(await kept(booking.event.id)).toHaveLength(1);
  });

  test('a hold written before its booking was funded still funds it, and is never paid back', async () => {
    const booking = await seedBooking();
    const set = (status: string) =>
      owner.query('update applications set status = $2 where id = $1', [booking.applicationIds[0], status]);
    await owner.query(
      `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
       values ($1, 'hold', $2, $3, $4)`,
      [booking.bookingId, amount.cents, amount.currency, booking.event.id],
    );
    await set('withdrawn');
    expect(await together([booking.event])).toEqual(['ignored_not_payable']);
    await set('pending');
    expect(await together([booking.event])).toEqual([]);
    expectFunded(await snapshot(booking), booking);
    expect(await kept(booking.event.id)).toEqual([]);
  });

  test('at the same moment, one charge funds a booking once or is kept once', async () => {
    const same = await seedBooking();
    expect(await together(Array.from({ length: 12 }, () => same.event))).toEqual([]);
    expectFunded(await snapshot(same), same);
    expect(await kept(same.event.id)).toEqual([]);

    const different = await seedBooking();
    const events = Array.from({ length: 12 }, () => ({ ...different.event, id: randomUUID() }));
    expect(await together(events)).toEqual(Array(11).fill('conflict'));
    expect((await snapshot(different)).entries).toHaveLength(1);
    expect(await kept(...events.map(({ id }) => id))).toHaveLength(11);

    const late = await seedBooking('cancelled');
    expect(await together(Array.from({ length: 12 }, () => late.event))).toEqual(['ignored_not_payable']);
    expect(await kept(late.event.id)).toHaveLength(1);

    const first = await seedBooking();
    const second = await seedBooking();
    expect(await together([first.event, { ...second.event, id: first.event.id }])).toEqual([
      'ignored_event_collision',
    ]);
    const holds = [...(await snapshot(first)).entries, ...(await snapshot(second)).entries];
    expect(holds).toHaveLength(1);
    expect(await kept(first.event.id)).toEqual([]);
  });

  test('answers 500 when the charge cannot be saved, and saves it when it comes again', async () => {
    const flaky = failingOnce((sql) => sql.includes('insert into public.unmatched_charges'));
    const second = createApiServer({ paymentProvider, systemDb: flaky }).listen(0, '127.0.0.1');
    await once(second, 'listening');
    const booking = await seedBooking('cancelled');
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await deliver(booking.event, true, second)).status).toBe(500);
      expect(await kept(booking.event.id)).toEqual([]);
      expect(await deliver(booking.event, true, second)).toEqual({ status: 200, body: '' });
      expect(await kept(booking.event.id)).toEqual([keptRow(booking.event, 'not_payable')]);
    } finally {
      alarm.mockRestore();
      second.close();
      second.closeAllConnections();
    }
  });

  test('pays a second charge back once, also after a crash, and leaves the hold of the booking', async () => {
    const booking = await seedBooking();
    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    const from = new Date().toISOString();
    const late = { ...booking.event, id: randomUUID() };
    expect(await together([late])).toEqual(['conflict']);

    // The first try pays back and then cannot save it. The next one must use the same key.
    const { rows: [row] } = await owner.query('select id from unmatched_charges where provider_event_id = $1', [late.id]);
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    const crashing = failingOnce((sql, params) =>
      sql.includes('update public.unmatched_charges') && params?.[0] === row.id && params?.[1] === 'sent');
    await new RefundDispatcher(crashing, paymentProvider).dispatch();
    expect(alarm.mock.calls).toEqual([['Refund dispatch transaction failed']]);
    alarm.mockRestore();
    expect(await kept(late.id)).toEqual([keptRow(late, 'duplicate_charge')]);
    const dispatcher = new RefundDispatcher(systemDb, paymentProvider);
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    expect(await together([late])).toEqual([]);

    const transactions = await paymentProvider.listTransactions({
      from,
      to: new Date(Date.now() + 60_000).toISOString(),
    });
    const refunds = transactions.filter(
      ({ type, reference }) => type === 'refund' && reference === booking.bookingId,
    );
    expect(refunds.map((refund) => refund.amount)).toEqual([late.amount]);
    const { rows } = await owner.query(
      'select status, provider_operation_id from unmatched_charges where provider_event_id = $1',
      [late.id],
    );
    expect(rows).toEqual([{ status: 'sent', provider_operation_id: refunds[0]!.id }]);
    expect((await snapshot(booking)).entries).toMatchObject([
      { type: 'hold', provider_event_id: booking.event.id },
    ]);
  });

  test('finds the booking of a reference in capital letters', async () => {
    const booking = await seedBooking();
    const event = { ...booking.event, reference: booking.bookingId.toUpperCase() };
    expect(await together([event])).toEqual([]);
    expect(await together([event])).toEqual([]);
    expectFunded(await snapshot(booking), booking);

    const other = { ...event, id: randomUUID() };
    expect(await together([other])).toEqual(['conflict']);
    expect(await kept(other.id)).toEqual([keptRow(other, 'duplicate_charge', booking.bookingId)]);
  });

  test('a charge whose id is a key of our own in the ledger is kept like any other', async () => {
    const booking = await seedBooking('cancelled');
    const event = { ...booking.event, id: `refund:${booking.bookingId}` };
    await owner.query('begin; set local session_replication_role = replica');
    await owner.query(
      `insert into ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
       values ($1, 'refund', 100, 'ZAR', $2)`,
      [booking.bookingId, event.id],
    );
    await owner.query('commit');
    expect(await together([event])).toEqual(['ignored_not_payable']);
    expect(await kept(event.id)).toEqual([keptRow(event, 'not_payable')]);
  });

  // Last, so that it looks at everything the tests above have saved.
  test('no charge is both in the ledger and waiting to be paid back', async () => {
    const { rows } = await owner.query(
      "select u.provider_event_id from unmatched_charges u join ledger_entries l using (provider_event_id) where l.type = 'hold'",
    );
    expect(rows).toEqual([]);
  });
});
