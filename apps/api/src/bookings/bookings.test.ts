import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { InMemoryBookingRepository } from './booking.repository.fake';

const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '33333333-3333-4333-8333-333333333333';
const JOB = '44444444-4444-4444-8444-444444444444';

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['client'],
  idVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

interface Body {
  booking: { id: string };
  checkout_url?: string;
  error: { code: string; message: string; details?: Record<string, unknown> };
}

const open: ReturnType<typeof createApiServer>[] = [];
afterEach(async () => {
  await Promise.all(
    open.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        }),
    ),
  );
});

const accounts = {
  users: new InMemoryUserRepository([
    user('c1'),
    user('c2'),
    user('w1', { types: ['worker'] }),
    user('c3', { idVerified: false }),
  ]),
  auth: new FakeAuthAdapter({ client: 'c1', other: 'c2', worker: 'w1', unverified: 'c3' }),
};

function start(options: Parameters<typeof createApiServer>[0] = {}) {
  const server = createApiServer({ ...accounts, ...options }).listen(0, '127.0.0.1');
  open.push(server);
  const port = once(server, 'listening').then(() => (server.address() as AddressInfo).port);
  async function request(path: string, init: RequestInit) {
    const response = await fetch(`http://127.0.0.1:${await port}${path}`, init);
    return {
      status: response.status,
      headers: response.headers,
      body: (await response.json().catch(() => null)) as Body,
    };
  }
  return {
    hire(
      id = FIRST,
      { token = 'client', key = 'hire' }: { token?: string; key?: string | null } = {},
    ) {
      return request(`/v1/applications/${id}/hire`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(key !== null && { 'Idempotency-Key': key }),
        },
      });
    },
    getBooking(id: string, token?: string, key?: string) {
      return request(`/v1/bookings/${id}`, {
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key && { 'Idempotency-Key': key }),
        },
      });
    },
  };
}

const application = {
  applicationId: FIRST,
  jobId: JOB,
  clientId: 'c1',
  workerId: 'w1',
  jobStatus: 'open',
  applicationStatus: 'pending',
  priceCents: 100000,
  currency: 'ZAR',
  startsAt: '2030-01-01T08:00:00.000Z',
} as const;

function setup(
  changes: Partial<ConstructorParameters<typeof InMemoryBookingRepository>[0][number]> = {},
  allowedOrigin?: string,
) {
  const bookings = new InMemoryBookingRepository([
    { ...application, ...changes },
    { ...application, applicationId: SECOND, workerId: 'w2' },
  ]);
  const paymentProvider = new FakePaymentProvider('test-only-secret');
  const checkout = vi.spyOn(paymentProvider, 'createCheckout');
  return { bookings, checkout, ...start({ bookings, paymentProvider, allowedOrigin }) };
}

test('requires an Idempotency-Key before creating a booking', async () => {
  const { hire, bookings, checkout } = setup();
  const response = await hire(FIRST, { key: null });
  expect(response.status).toBe(422);
  expect(response.body.error).toMatchObject({
    code: 'validation_failed',
    details: { field: 'idempotency_key' },
  });
  expect(bookings.bookings.size).toBe(0);
  expect(checkout).not.toHaveBeenCalled();
});

test('returns the pending booking and creates checkout for the job price plus the fee', async () => {
  const { hire, bookings, checkout } = setup();
  const result = await hire();
  expect(result.status).toBe(201);
  const id = result.body.booking.id;
  expect(result.body).toEqual({
    booking: {
      id: expect.any(String),
      job_id: JOB,
      status: 'awaiting_payment',
      price_cents: 100000,
      fee_cents: 15000,
      total_cents: 115000,
      currency: 'ZAR',
      expires_at: null,
      funded_at: null,
    },
    checkout_url: `https://payments.example.test/checkout/${id}`,
  });
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledExactlyOnceWith({
    reference: id,
    amount: { cents: 115000, currency: 'ZAR' },
    idempotencyKey: `checkout:${id}`,
  });
});

test('the same hire key replays a concurrent request and its first response', async () => {
  const { hire, bookings, checkout } = setup();
  const [a, b] = await Promise.all([hire(), hire()]);
  expect([a.status, b.status]).toEqual([201, 201]);
  expect(a.body).toEqual(b.body);
  expect(
    [a, b].filter((result) => result.headers.get('idempotency-replayed') === 'true'),
  ).toHaveLength(1);
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledTimes(1);
});

test('the same hire key cannot hire a different application', async () => {
  const { hire, bookings, checkout } = setup();
  expect((await hire()).status).toBe(201);
  const result = await hire(SECOND);
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('idempotency_conflict');
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledTimes(1);
});

test.each([
  ['the same', FIRST],
  ['another', SECOND],
])(
  'a fresh key cannot create a booking for %s applicant on a job with a live booking',
  async (_label, id) => {
    const { hire, bookings, checkout } = setup();
    expect((await hire()).status).toBe(201);
    const result = await hire(id, { key: 'fresh' });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('invalid_state');
    expect(bookings.bookings.size).toBe(1);
    expect(checkout).toHaveBeenCalledTimes(1);
  },
);

test.each([
  [FIRST, 'other', 403, 'forbidden'],
  [UNKNOWN, 'client', 404, 'not_found'],
  ['malformed', 'client', 404, 'not_found'],
  [FIRST, 'worker', 403, 'permission_denied'],
  [FIRST, 'unverified', 403, 'permission_denied'],
])('refuses application %s for %s without creating a booking', async (id, token, status, code) => {
  const { hire, bookings, checkout } = setup();
  const result = await hire(id, { token });
  expect(result.status).toBe(status);
  expect(result.body.error.code).toBe(code);
  expect(bookings.bookings.size).toBe(0);
  expect(checkout).not.toHaveBeenCalled();
});

test.each([
  ['closed job', { jobStatus: 'cancelled' }],
  ['rejected application', { applicationStatus: 'rejected' }],
  ['withdrawn application', { applicationStatus: 'withdrawn' }],
] as const)('returns invalid_state for a %s', async (_label, change) => {
  const { hire, bookings, checkout } = setup(change);
  const result = await hire();
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('invalid_state');
  expect(bookings.bookings.size).toBe(0);
  expect(checkout).not.toHaveBeenCalled();
});

test('a checkout failure returns 502 and leaves the booking awaiting payment', async () => {
  const { hire, bookings, checkout } = setup();
  checkout.mockRejectedValueOnce(new Error('Private provider failure'));
  const result = await hire();
  expect(result.status).toBe(502);
  expect(result.body.error).toEqual({
    code: 'payment_provider_unavailable',
    message: expect.any(String),
  });
  expect(result.body.error.message).not.toContain('Private provider failure');
  expect([...bookings.bookings.values()]).toMatchObject([
    { booking: { status: 'awaiting_payment', expires_at: null } },
  ]);
});

test('the same hire key replays a checkout failure without repeating the charge request', async () => {
  const { hire, bookings, checkout } = setup();
  checkout.mockRejectedValueOnce(new Error('Provider unavailable'));
  const first = await hire();
  expect(first.status).toBe(502);
  const replay = await hire();
  expect(replay.status).toBe(502);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect(replay.body).toEqual(first.body);
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledTimes(1);
});

test('without a payment provider hire is refused before any booking is written', async () => {
  const bookings = new InMemoryBookingRepository([application]);
  const { hire } = start({ bookings });
  const result = await hire();
  expect(result.status).toBe(503);
  expect(result.body.error.code).toBe('bookings_unavailable');
  expect(bookings.bookings.size).toBe(0);
});

test('FR-14 includes the configured checkout return URL for the booking', async () => {
  const webOrigin = 'https://jeeker.example.test';
  const { hire, checkout } = setup({}, webOrigin);
  const result = await hire();
  expect(result.status).toBe(201);
  const id = result.body.booking.id;
  const returnUrl = `${webOrigin}/bookings/${id}/payment`;
  expect(checkout).toHaveBeenCalledExactlyOnceWith({
    reference: id,
    amount: { cents: 115000, currency: 'ZAR' },
    idempotencyKey: `checkout:${id}`,
    returnUrl,
  });
  expect(new URL(result.body.checkout_url!).searchParams.get('return')).toBe(returnUrl);
});

test.each(['client', 'worker'])(
  'FR-14 the %s can read the booking without a provider',
  async (token) => {
    const { bookings, hire } = setup();
    const hired = await hire();
    const { getBooking } = start({ bookings });
    const result = await getBooking(hired.body.booking.id, token);
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(result.body).toEqual({ booking: hired.body.booking });
  },
);

test('FR-14 returns the current booking on repeated GETs with the same key', async () => {
  const { bookings, getBooking, hire } = setup();
  const hired = await hire();
  const id = hired.body.booking.id;
  const first = await getBooking(id, 'client', 'same-key');
  expect(first.status).toBe(200);
  expect(first.body).toEqual({ booking: hired.body.booking });

  const fundedAt = '2026-12-09T12:30:00.000Z';
  const row = bookings.bookings.get(id)!;
  bookings.bookings.set(id, {
    ...row,
    booking: { ...row.booking, status: 'funded', funded_at: fundedAt },
  });
  const updated = await getBooking(id, 'client', 'same-key');
  expect(updated.status).toBe(200);
  expect(updated.body).toEqual({
    booking: { ...hired.body.booking, status: 'funded', funded_at: fundedAt },
  });
});

test('FR-14 returns the same 404 for a nonparty, a missing booking, and a malformed id', async () => {
  const { getBooking, hire } = setup();
  const {
    body: { booking },
  } = await hire();
  const results = await Promise.all([
    getBooking(booking.id, 'other'),
    getBooking(UNKNOWN, 'client'),
    getBooking('malformed', 'client'),
  ]);
  for (const result of results) {
    expect(result.status).toBe(404);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(result.body).toEqual({
      error: { code: 'not_found', message: expect.any(String) },
    });
    expect(result.body).toEqual(results[0]!.body);
  }
});

test('FR-14 returns 401 to a signed-out caller', async () => {
  const { getBooking, hire } = setup();
  const {
    body: { booking },
  } = await hire();
  const result = await getBooking(booking.id);
  expect(result.status).toBe(401);
  expect(result.body.error.code).toBe('unauthenticated');
  expect(result.headers.get('cache-control')).toBe('no-store');
});

test.each([
  ['an unverified party', { idVerified: false }],
  ['an admin-only party', { types: [], adminLevel: 'support' }],
] satisfies [string, Partial<UserAccount>][])(
  'FR-14 refuses %s with the permission error shape',
  async (_label, changes) => {
    const { bookings, hire } = setup();
    const {
      body: { booking },
    } = await hire();
    const { getBooking } = start({
      bookings,
      users: new InMemoryUserRepository([user('c1', changes)]),
    });
    const result = await getBooking(booking.id, 'client');
    expect(result.status).toBe(403);
    expect(result.body).toEqual({
      error: {
        code: 'permission_denied',
        message: expect.any(String),
        details: { permission: 'bookings.view', level_required: 2 },
      },
    });
  },
);

test('FR-14 returns 503 when the booking repository is unavailable', async () => {
  const { getBooking } = start();
  const result = await getBooking(UNKNOWN, 'client');
  expect(result.status).toBe(503);
  expect(result.body.error.code).toBe('bookings_unavailable');
  expect(result.headers.get('cache-control')).toBe('no-store');
});
