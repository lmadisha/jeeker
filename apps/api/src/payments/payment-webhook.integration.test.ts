import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { ProviderEvent } from '@jeeker/payments';
import { FakePaymentProvider } from '@jeeker/payments/testing';
import { PAYOUT_MAX_ATTEMPTS } from '@jeeker/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { createDb, createSystemDb, type SystemDb, type Tx } from '../db';
import { RefundDispatcher } from '../refunds/dispatcher';
import { createApiServer } from '../server';

const url = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

describe.skipIf(!url || !appUrl || !systemUrl)('payment webhook (jeeker_system)', () => {
  const owner = new Client({ connectionString: url });
  const app = createDb(appUrl!);
  const systemDb = createSystemDb(systemUrl!);
  const paymentProvider = new FakePaymentProvider(randomUUID());
  const refunds = new RefundDispatcher(systemDb, paymentProvider, { mode: 'test' });
  const server = createApiServer({ paymentProvider, systemDb, refunds });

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

  async function seedBooking() {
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
       select $1, id, $2, client_id, $3, price_cents, $4, currency, 'awaiting_payment', starts_at
       from jobs where id = $5`,
      [bookingId, applicationIds[0], workers[0]!.id, fee, jobId],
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

  async function deliver(event: ProviderEvent, valid = true, destination = server) {
    const { port } = destination.address() as AddressInfo;
    const body = JSON.stringify(event);
    const headers = paymentProvider.signMessage(Buffer.from(valid ? body : body + ' '));
    const response = await fetch(`http://127.0.0.1:${port}/v1/webhooks/payments`, {
      method: 'POST',
      headers,
      body,
    });
    return { status: response.status, body: await response.text() };
  }

  async function charges(event: ProviderEvent) {
    const result = await owner.query(
      `select *, extract(epoch from next_attempt_at - updated_at)::integer as retry_seconds
         from public.unmatched_charges where provider_event_id = $1`,
      [event.id],
    );
    return result.rows;
  }

  function refundRequest(event: ProviderEvent) {
    return {
      reference: event.reference,
      chargeId: event.id,
      amount: event.amount,
      idempotencyKey: `refund-unmatched:${event.id}`,
    };
  }

  function unknownCharge(): ProviderEvent {
    return { id: randomUUID(), reference: randomUUID(), type: 'CHARGE_SUCCEEDED', amount };
  }

  async function expectRefunded(event: ProviderEvent, reason: string, bookingId: string | null) {
    await expect.poll(() => charges(event)).toEqual([
      expect.objectContaining({
        reference: event.reference,
        booking_id: bookingId,
        amount_cents: String(event.amount.cents),
        currency: event.amount.currency,
        reason,
        idempotency_key: refundRequest(event).idempotencyKey,
        status: 'refunded',
        attempts: 1,
        refund_operation_id: expect.stringMatching(/^refund-/),
        last_error: null,
      }),
    ]);
  }

  async function makeRetryDue(event: ProviderEvent) {
    await owner.query(
      "update public.unmatched_charges set next_attempt_at = now() where provider_event_id = $1",
      [event.id],
    );
  }

  async function onServer(
    options: Parameters<typeof createApiServer>[0],
    run: (destination: typeof server) => Promise<void>,
  ) {
    const destination = createApiServer(options);
    destination.listen(0, '127.0.0.1');
    await once(destination, 'listening');
    try {
      await run(destination);
    } finally {
      destination.close();
      destination.closeAllConnections();
      await once(destination, 'close');
    }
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

    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    expect(await snapshot(booking)).toEqual(funded);
    expect(await charges(booking.event)).toEqual([]);
  });

  test('FR-14: a replay after the work is marked done never refunds the original hold', async () => {
    const booking = await seedBooking();
    expect((await deliver(booking.event)).status).toBe(200);
    await owner.query(
      `update public.bookings set status = 'marked_done', marked_done_at = now(),
         auto_release_at = now() + interval '1 day' where id = $1`,
      [booking.bookingId],
    );
    const before = await snapshot(booking);
    expect((await deliver(booking.event)).status).toBe(200);
    expect(await snapshot(booking)).toEqual(before);
    expect(await charges(booking.event)).toEqual([]);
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

  test('FR-14: refunds a different charge after funding and preserves the original hold', async () => {
    const booking = await seedBooking();
    await paymentProvider.createCheckout({
      amount,
      reference: booking.bookingId,
      idempotencyKey: `checkout:${booking.bookingId}`,
    });
    expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
    const funded = await snapshot(booking);
    expectFunded(funded, booking);
    const event = { ...booking.event, id: randomUUID() };
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refund = vi.spyOn(paymentProvider, 'refund');

    try {
      expect(await deliver(event)).toEqual({ status: 200, body: '' });
      expect(alarm).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(alarm.mock.calls[0])).toContain(event.id);
      expect(JSON.stringify(alarm.mock.calls[0])).toContain(booking.bookingId);
      await expectRefunded(event, 'duplicate_charge', booking.bookingId);
      expect(refund.mock.calls).toEqual([[refundRequest(event)]]);
      expect(await snapshot(booking)).toEqual(funded);
      await expect(paymentProvider.releasePayout({
        amount: { ...amount, cents: price },
        reference: booking.bookingId,
        idempotencyKey: `payout:${booking.bookingId}`,
        destination: 'test-recipient',
      })).resolves.toMatchObject({ id: expect.stringMatching(/^payout-/) });
    } finally {
      refund.mockRestore();
      alarm.mockRestore();
    }
  });

  test('FR-14: refunds a signed charge arriving after the unpaid expiry sweep', async () => {
    const booking = await seedBooking();
    await owner.query(
      "update public.bookings set expires_at = now() - interval '1 second' where id = $1",
      [booking.bookingId],
    );
    await owner.query('select public.expire_unpaid_bookings()');
    const before = await snapshot(booking);
    expect(before.booking.status).toBe('cancelled');
    const refund = vi.spyOn(paymentProvider, 'refund');
    try {
      expect((await deliver(booking.event)).status).toBe(200);
      await expectRefunded(booking.event, 'not_payable', booking.bookingId);
      expect(refund.mock.calls).toEqual([[refundRequest(booking.event)]]);
      expect(await snapshot(booking)).toEqual(before);
    } finally {
      refund.mockRestore();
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
    'FR-14: refunds when %s before the charge arrived',
    async (_name, sql, value, target) => {
      const booking = await seedBooking();
      await owner.query(sql, [target === 'job' ? booking.jobId : booking.applicationIds[0], value]);
      const before = await snapshot(booking);
      const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
      const refund = vi.spyOn(paymentProvider, 'refund');
      try {
        expect(await deliver(booking.event)).toEqual({ status: 200, body: '' });
        expect(alarm).toHaveBeenCalledWith(
          'Payment webhook alarm',
          'ignored_not_payable',
          expect.anything(),
        );
        await expectRefunded(booking.event, 'not_payable', booking.bookingId);
        expect(refund.mock.calls).toEqual([[refundRequest(booking.event)]]);
        expect(await snapshot(booking)).toEqual(before);
      } finally {
        refund.mockRestore();
        alarm.mockRestore();
      }
    },
  );

  test.each([
    ['incorrect amount', 'amount_mismatch', { amount: { ...amount, cents: amount.cents - 1 } }],
    ['incorrect currency', 'amount_mismatch', { amount: { ...amount, currency: 'USD' } }],
    ['unknown booking', 'unknown_booking', { reference: randomUUID() }],
    ['malformed reference', 'unknown_booking', { reference: 'invalid-booking-id' }],
    ['failed charge', null, { type: 'CHARGE_FAILED' }],
  ] satisfies [string, string | null, Partial<ProviderEvent>][])(
    'FR-14: handles a %s without creating a hold or changing the booking',
    async (_name, reason, overrides) => {
      const booking = await seedBooking();
      const before = await snapshot(booking);
      expect(before.entries).toEqual([]);
      const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
      const refund = vi.spyOn(paymentProvider, 'refund');

      try {
        const event = { ...booking.event, ...overrides };
        expect(await deliver(event)).toEqual({
          status: 200,
          body: '',
        });
        expect(alarm).toHaveBeenCalledTimes(reason ? 1 : 0);
        if (reason) {
          await expectRefunded(event, reason, reason === 'unknown_booking' ? null : booking.bookingId);
          expect(refund.mock.calls).toEqual([[refundRequest(event)]]);
        } else {
          expect(await charges(event)).toEqual([]);
          expect(refund).not.toHaveBeenCalled();
        }
        expect(await snapshot(booking)).toEqual(before);
      } finally {
        refund.mockRestore();
        alarm.mockRestore();
      }
    },
  );

  test('FR-14: concurrent deliveries of an unmatched charge create one row and one refund', async () => {
    const event = unknownCharge();
    const refund = vi.spyOn(paymentProvider, 'refund');
    try {
      expect((await Promise.all([deliver(event), deliver(event)])).map(({ status }) => status))
        .toEqual([200, 200]);
      await expectRefunded(event, 'unknown_booking', null);
      expect((await deliver(event)).status).toBe(200);
      await refunds.dispatch(event.id);
      expect(refund.mock.calls).toEqual([[refundRequest(event)]]);
    } finally {
      refund.mockRestore();
    }
  });

  test('FR-14: an event id that already funded another booking is alarmed, never refunded', async () => {
    const first = await seedBooking();
    expect(await deliver(first.event)).toEqual({ status: 200, body: '' });
    const second = await seedBooking();
    const before = await snapshot(second);
    const event = { ...second.event, id: first.event.id };
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refund = vi.spyOn(paymentProvider, 'refund');
    try {
      expect(await deliver(event)).toEqual({ status: 200, body: '' });
      expect(alarm.mock.calls[0]?.[1]).toBe('ignored_event_collision');
      expect(await snapshot(second)).toEqual(before);
      expect((await snapshot(first)).booking).toMatchObject({ status: 'funded' });
      expect(await charges(event)).toEqual([]);
      expect(refund).not.toHaveBeenCalled();
    } finally {
      refund.mockRestore();
      alarm.mockRestore();
    }
  });

  test('FR-14: a hung provider refund times out and backs off', async () => {
    const event = unknownCharge();
    await owner.query(
      `insert into public.unmatched_charges
         (provider_event_id, reference, amount_cents, currency, reason, idempotency_key)
       values ($1, $2, 1250, 'ZAR', 'unknown_booking', 'refund-unmatched:' || $1)`,
      [event.id, event.reference],
    );
    const hung = { refund: () => new Promise(() => {}) } as unknown as typeof paymentProvider;
    await new RefundDispatcher(systemDb, hung, { mode: 'test', timeoutMs: 50 }).dispatch(event.id);
    expect(await charges(event)).toEqual([
      expect.objectContaining({ status: 'pending', attempts: 1, last_error: 'refund_provider_error' }),
    ]);
  });

  test('FR-14: a failed outbox insert returns 500 and a provider retry records the charge', async () => {
    const event = unknownCharge();
    let failInsert = true;
    const failingDb: SystemDb = {
      transaction: (run) => systemDb.transaction((tx) => {
        const query = ((sql: string, values: unknown[]) => {
          if (failInsert && /insert into public\.unmatched_charges/i.test(sql)) {
            return Promise.reject(new Error('Injected insert failure'));
          }
          return tx.query(sql, values);
        }) as Tx['query'];
        return run({ query });
      }),
    };
    const refund = vi.spyOn(paymentProvider, 'refund');
    try {
      await onServer({ paymentProvider, systemDb: failingDb, refunds }, async (destination) => {
        const failed = await deliver(event, true, destination);
        expect(failed.status).toBe(500);
        expect(JSON.parse(failed.body)).toMatchObject({ error: { code: 'internal_error' } });
        expect(await charges(event)).toEqual([]);
        expect(refund).not.toHaveBeenCalled();
        failInsert = false;
        expect((await deliver(event, true, destination)).status).toBe(200);
        await expectRefunded(event, 'unknown_booking', null);
        expect(refund.mock.calls).toEqual([[refundRequest(event)]]);
      });
    } finally {
      refund.mockRestore();
    }
  });

  test('FR-14: provider errors back off and the final attempt is terminal', async () => {
    const event = unknownCharge();
    const refund = vi.spyOn(paymentProvider, 'refund').mockRejectedValue(new Error('Provider failure'));
    const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await deliver(event)).status).toBe(200);
      await expect.poll(() => charges(event)).toEqual([
        expect.objectContaining({ status: 'pending', attempts: 1, retry_seconds: 60 }),
      ]);
      for (let attempt = 1; attempt < PAYOUT_MAX_ATTEMPTS; attempt++) {
        const [pending] = await charges(event);
        expect(pending).toMatchObject({
          status: 'pending', attempts: attempt, retry_seconds: Math.min(60 * 2 ** (attempt - 1), 3600),
        });
        await refunds.dispatch(event.id);
        expect(refund).toHaveBeenCalledTimes(attempt);
        await makeRetryDue(event);
        await refunds.dispatch(event.id);
      }
      expect(await charges(event)).toEqual([
        expect.objectContaining({ status: 'failed', attempts: PAYOUT_MAX_ATTEMPTS, refund_operation_id: null, last_error: expect.any(String) }),
      ]);
      expect(alarm.mock.calls.some(([message, ...fields]) =>
        typeof message === 'string' && /refund/i.test(message) && JSON.stringify(fields).includes(event.id),
      )).toBe(true);
      expect((await deliver(event)).status).toBe(200);
      await refunds.dispatch(event.id);
      expect(refund.mock.calls).toEqual(Array.from({ length: PAYOUT_MAX_ATTEMPTS }, () => [refundRequest(event)]));
    } finally {
      alarm.mockRestore();
      refund.mockRestore();
    }
  });

  test('FR-14: a due retry can refund successfully using the original idempotency key', async () => {
    const event = unknownCharge();
    const refund = vi.spyOn(paymentProvider, 'refund').mockRejectedValueOnce(new Error('Transient failure'));
    try {
      expect((await deliver(event)).status).toBe(200);
      await expect.poll(() => charges(event)).toEqual([
        expect.objectContaining({ status: 'pending', attempts: 1, retry_seconds: 60 }),
      ]);
      await makeRetryDue(event);
      await refunds.dispatch(event.id);
      expect(await charges(event)).toEqual([
        expect.objectContaining({ status: 'refunded', attempts: 2, last_error: null, refund_operation_id: expect.stringMatching(/^refund-/) }),
      ]);
      expect(refund.mock.calls).toEqual([[refundRequest(event)], [refundRequest(event)]]);
    } finally {
      refund.mockRestore();
    }
  });

  test('FR-14: an unset live gate leaves a pending refund and the live opt-in can dispatch it', async () => {
    const event = unknownCharge();
    vi.stubEnv('REFUNDS_LIVE', undefined);
    const refund = vi.spyOn(paymentProvider, 'refund');
    try {
      await onServer({ paymentProvider, systemDb }, async (destination) => {
        expect((await deliver(event, true, destination)).status).toBe(200);
        expect(await charges(event)).toEqual([expect.objectContaining({ status: 'pending', attempts: 0 })]);
        expect(refund).not.toHaveBeenCalled();
      });
      await new RefundDispatcher(systemDb, paymentProvider, { mode: 'live', liveEnabled: true }).dispatch(event.id);
      await expectRefunded(event, 'unknown_booking', null);
      vi.stubEnv('REFUNDS_LIVE', 'true');
      const enabled = unknownCharge();
      await onServer({ paymentProvider, systemDb }, async (destination) => {
        expect((await deliver(enabled, true, destination)).status).toBe(200);
        await expectRefunded(enabled, 'unknown_booking', null);
      });
      expect(refund.mock.calls).toEqual([[refundRequest(event)], [refundRequest(enabled)]]);
    } finally {
      refund.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
