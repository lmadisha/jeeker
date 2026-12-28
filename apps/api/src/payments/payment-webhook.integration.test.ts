import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb } from '../db';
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

  async function deliver(event: ProviderEvent, valid = true) {
    const { port } = server.address() as AddressInfo;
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
      } finally {
        alarm.mockRestore();
      }
    },
  );

  test.each([
    ['cancelled booking', 'cancelled', {}],
    ['incorrect amount', 'awaiting_payment', { amount: { ...amount, cents: amount.cents - 1 } }],
    ['incorrect currency', 'awaiting_payment', { amount: { ...amount, currency: 'USD' } }],
    ['unknown booking', 'awaiting_payment', { reference: randomUUID() }],
    ['malformed reference', 'awaiting_payment', { reference: 'invalid-booking-id' }],
    ['failed charge', 'awaiting_payment', { type: 'CHARGE_FAILED' }],
  ] satisfies [string, 'awaiting_payment' | 'cancelled', Partial<ProviderEvent>][])(
    'acknowledges a %s without creating a hold or changing records',
    async (_name, status, overrides) => {
      const booking = await seedBooking(status);
      const before = await snapshot(booking);
      expect(before.entries).toEqual([]);
      const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});

      try {
        expect(await deliver({ ...booking.event, ...overrides })).toEqual({
          status: 200,
          body: '',
        });
        expect(alarm).toHaveBeenCalledTimes('type' in overrides ? 0 : 1);
        expect(await snapshot(booking)).toEqual(before);
      } finally {
        alarm.mockRestore();
      }
    },
  );
});
