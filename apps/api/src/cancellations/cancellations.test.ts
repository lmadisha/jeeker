import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryBookingRepository } from '../bookings/booking.repository.fake';
import { InMemoryLedgerRepository } from '../ledger/ledger.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import type { PayoutDispatcher } from '../payouts/dispatcher';
import { createApiServer } from '../server';
import { InMemoryCancellationRepository } from './cancellation.repository.fake';
import type { RefundDispatcher } from './refund-dispatcher';

const APPLICATION = '11111111-1111-4111-8111-111111111111';
const UNKNOWN = '33333333-3333-4333-8333-333333333333';
const JOB = '44444444-4444-4444-8444-444444444444';
const STARTS_AT = '2030-01-01T08:00:00.000Z';
const FUNDED_AT = '2029-12-01T08:00:00.000Z';
const TOTAL = 115000;

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id, types: ['client'], idVerified: true, hasPayoutAccount: false, adminLevel: null,
  suspended: false, detailsComplete: true, phone: `fixture:${id}`, emailVerified: true, ...over,
});

const application = {
  applicationId: APPLICATION, jobId: JOB, clientId: 'c1', workerId: 'w1', jobStatus: 'open',
  applicationStatus: 'pending', priceCents: 100000, currency: 'ZAR', startsAt: STARTS_AT,
  job: { title: 'Paint a fence', starts_at: STARTS_AT, area: 'Claremont', address: '1 Fixture Street' },
  clientFirstName: 'Cleo', workerFirstName: 'Wade', clientPhone: '+12025550101', workerPhone: '+12025550102',
} as const;

const open: ReturnType<typeof createApiServer>[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  })));
});

interface Body {
  booking?: { id: string; status: string };
  cancellation?: { refund_cents: number; worker_cents: number; platform_cents: number; currency: string; cancelled_by: string };
  error: { code: string; details?: { quote?: { refund_cents: number; worker_cents: number; platform_cents: number }; field?: string } };
}

/** A funded booking starting 2030-01-01 08:00, with the clock `hoursBefore` hours ahead of the start. */
async function setup({ hoursBefore = 400, fundedAt = FUNDED_AT } = {}) {
  let now = Date.parse(STARTS_AT) - hoursBefore * 3_600_000;
  const users = new InMemoryUserRepository([
    user('c1'), user('c2'), user('w1', { types: ['worker'] }), user('w2', { types: ['worker'] }),
    user('c3', { idVerified: false }),
  ]);
  const bookings = new InMemoryBookingRepository([application], users);
  const hired = await bookings.hire('c1', APPLICATION);
  if (typeof hired === 'string') throw new Error(hired);
  const stored = bookings.bookings.get(hired.id)!.booking;
  stored.status = 'funded';
  stored.funded_at = fundedAt;

  const ledger = new InMemoryLedgerRepository();
  const notifications = new InMemoryNotificationRepository();
  const cancellations = new InMemoryCancellationRepository(bookings, ledger, notifications);
  const refunds = { dispatch: vi.fn(async () => {}), start: vi.fn() };
  const payouts = { dispatch: vi.fn(async () => {}), start: vi.fn() };
  const server = createApiServer({
    users,
    auth: new FakeAuthAdapter({ client: 'c1', other: 'c2', worker: 'w1', stranger: 'w2', unverified: 'c3' }),
    bookings, cancellations, notifications,
    refunds: refunds as unknown as RefundDispatcher,
    payouts: payouts as unknown as PayoutDispatcher,
    now: () => now,
  }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;

  async function cancel(
    id: string,
    { token = 'client', key = 'cancel-1', body = {} as unknown }: { token?: string; key?: string | null; body?: unknown } = {},
  ) {
    const response = await fetch(`http://127.0.0.1:${port}/v1/bookings/${id}/cancel`, {
      method: 'POST',
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(key !== null && { 'Idempotency-Key': key }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: (await response.json().catch(() => null)) as Body };
  }

  const outflows = async () => (await ledger.entries(hired.id)).reduce((sum, row) => sum + row.amount_cents, 0);
  return {
    id: hired.id, stored, ledger, cancellations, notifications, refunds, payouts, cancel, outflows,
    setNow: (value: number) => { now = value; },
  };
}

test('FR-17 checks sign-in, permission, key and body before touching the booking', async () => {
  const { id, cancel, cancellations, stored } = await setup();
  const spy = vi.spyOn(cancellations, 'cancel');
  for (const [options, status, code] of [
    [{ token: '' }, 401, 'unauthenticated'],
    [{ token: 'unverified', body: { refund_cents: TOTAL } }, 403, 'id_not_verified'],
    [{ key: null, body: { refund_cents: TOTAL } }, 422, 'validation_failed'],
    [{ body: {} }, 422, 'validation_failed'],
    [{ body: { refund_cents: 1.5 } }, 422, 'validation_failed'],
    [{ body: { refund_cents: -1 } }, 422, 'validation_failed'],
    [{ body: { refund_cents: '115000' } }, 422, 'validation_failed'],
  ] as const) {
    const result = await cancel(id, options);
    expect([result.status, result.body.error.code]).toEqual([status, code]);
  }
  expect(spy).not.toHaveBeenCalled();
  expect(stored.status).toBe('funded');
});

test('FR-17 hides a booking from outsiders the same way as a missing one', async () => {
  const { id, cancel, cancellations } = await setup();
  const spy = vi.spyOn(cancellations, 'cancel');
  const results = await Promise.all([
    cancel(UNKNOWN, { body: { refund_cents: TOTAL } }),
    cancel('bad-id', { body: { refund_cents: TOTAL } }),
    cancel(id, { token: 'other', body: { refund_cents: TOTAL } }),
    cancel(id, { token: 'stranger', body: { refund_cents: TOTAL } }),
  ]);
  for (const result of results) {
    expect(result.status).toBe(404);
    expect(result.body.error.code).toBe('not_found');
  }
  expect(spy).not.toHaveBeenCalled();
});

test('FR-17 a client cancelling long before the start is refunded in full', async () => {
  const { id, cancel, stored, outflows, refunds, payouts, cancellations, notifications } = await setup();
  const result = await cancel(id, { body: { refund_cents: TOTAL } });
  expect(result.status).toBe(200);
  expect(result.body.booking).toMatchObject({ id, status: 'refunded' });
  expect(result.body.cancellation).toEqual({
    refund_cents: TOTAL, worker_cents: 0, platform_cents: 0, currency: 'ZAR', cancelled_by: 'client',
  });
  expect(stored.status).toBe('refunded');
  expect(await outflows()).toBe(TOTAL);
  expect(cancellations.refunds).toEqual([
    { bookingId: id, amountCents: TOTAL, currency: 'ZAR', requestedBy: 'c1', idempotencyKey: `refund:${id}` },
  ]);
  expect(cancellations.payouts).toEqual([]);
  expect(cancellations.effects).toEqual([{ bookingId: id, job: 'cancelled', withdrawn: false, cancellationCounted: false }]);
  expect(refunds.dispatch).toHaveBeenCalledExactlyOnceWith(id);
  expect(payouts.dispatch).toHaveBeenCalledExactlyOnceWith(id);
  expect(notifications.rows).toMatchObject([{ user_id: 'w1', kind: 'cancellation', path: `/bookings/${id}` }]);
});

test('FR-17 a late client cancellation splits the amounts so they add up to what was paid', async () => {
  const { id, cancel, ledger, cancellations, outflows } = await setup({ hoursBefore: 1, fundedAt: '2029-12-31T00:00:00.000Z' });
  const result = await cancel(id, { body: { refund_cents: 57500 } });
  expect(result.status).toBe(200);
  expect(result.body.cancellation).toEqual({
    refund_cents: 57500, worker_cents: 50000, platform_cents: 7500, currency: 'ZAR', cancelled_by: 'client',
  });
  expect((await ledger.entries(id)).map(({ type, amount_cents }) => [type, amount_cents]).sort())
    .toEqual([['fee', 7500], ['refund', 57500], ['release', 50000]]);
  expect(await outflows()).toBe(TOTAL);
  expect(cancellations.payouts).toEqual([
    { bookingId: id, amountCents: 50000, currency: 'ZAR', idempotencyKey: `payout:${id}` },
  ]);
});

test('FR-17 a stale refund is answered with the current quote and changes nothing', async () => {
  const { id, cancel, stored, ledger, refunds } = await setup({ hoursBefore: 1, fundedAt: '2029-12-31T00:00:00.000Z' });
  const result = await cancel(id, { body: { refund_cents: TOTAL } });
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('quote_changed');
  expect(result.body.error.details?.quote).toMatchObject({ refund_cents: 57500, worker_cents: 50000, platform_cents: 7500 });
  expect(stored.status).toBe('funded');
  expect(await ledger.entries(id)).toEqual([]);
  expect(refunds.dispatch).not.toHaveBeenCalled();
  // The same key can carry the corrected amount: only a committed cancellation is remembered.
  expect((await cancel(id, { body: { refund_cents: 57500 } })).status).toBe(200);
});

test('FR-17 a retry with the same key replays the success and refunds once', async () => {
  const { id, cancel, cancellations, refunds, payouts, ledger } = await setup();
  const first = await cancel(id, { body: { refund_cents: TOTAL } });
  const retry = await cancel(id, { body: { refund_cents: TOTAL } });
  expect([first.status, retry.status]).toEqual([200, 200]);
  expect(retry.headers.get('idempotency-replayed')).toBe('true');
  expect(retry.body.cancellation).toEqual(first.body.cancellation);
  expect(cancellations.refunds).toHaveLength(1);
  expect(await ledger.entries(id)).toHaveLength(1);
  expect(refunds.dispatch).toHaveBeenCalledTimes(1);
  expect(payouts.dispatch).toHaveBeenCalledTimes(1);

  const again = await cancel(id, { key: 'cancel-2', body: { refund_cents: TOTAL } });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe('not_cancellable');
  expect(cancellations.refunds).toHaveLength(1);

  const reused = await cancel(id, { body: { refund_cents: 1 } });
  expect(reused.status).toBe(409);
  expect(reused.body.error.code).toBe('idempotency_conflict');
});

test('FR-17 two cancellations with different keys settle once', async () => {
  const { id, cancel, cancellations, outflows } = await setup();
  const results = await Promise.all([
    cancel(id, { key: 'a', body: { refund_cents: TOTAL } }),
    cancel(id, { key: 'b', token: 'worker', body: { refund_cents: TOTAL } }),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(cancellations.refunds).toHaveLength(1);
  expect(await outflows()).toBe(TOTAL);
});

test.each(['awaiting_payment', 'marked_done', 'completed', 'disputed', 'cancelled', 'refunded'] as const)(
  'FR-17 refuses a %s booking', async (status) => {
    const { id, cancel, stored, cancellations } = await setup();
    stored.status = status;
    const result = await cancel(id, { body: { refund_cents: TOTAL } });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('not_cancellable');
    expect(cancellations.refunds).toEqual([]);
  },
);

test('FR-17 refuses at and after the original start', async () => {
  const { id, cancel, setNow, cancellations } = await setup();
  for (const at of [Date.parse(STARTS_AT), Date.parse(STARTS_AT) + 1]) {
    setNow(at);
    const result = await cancel(id, { body: { refund_cents: TOTAL } });
    expect([result.status, result.body.error.code]).toEqual([409, 'not_cancellable']);
  }
  expect(cancellations.refunds).toEqual([]);
});

test.each([[48, false], [23, true]])(
  'FR-17 a worker cancelling %i hours before the start refunds in full, reopens the job and counts it late: %s',
  async (hoursBefore, counted) => {
    const { id, cancel, cancellations, notifications, outflows } = await setup({ hoursBefore });
    const result = await cancel(id, { token: 'worker', body: { refund_cents: TOTAL } });
    expect(result.status).toBe(200);
    expect(result.body.cancellation).toEqual({
      refund_cents: TOTAL, worker_cents: 0, platform_cents: 0, currency: 'ZAR', cancelled_by: 'worker',
    });
    expect(await outflows()).toBe(TOTAL);
    expect(cancellations.payouts).toEqual([]);
    expect(cancellations.effects).toEqual([{ bookingId: id, job: 'open', withdrawn: true, cancellationCounted: counted }]);
    expect(notifications.rows).toMatchObject([{ user_id: 'c1', kind: 'cancellation', path: `/bookings/${id}` }]);
  },
);
