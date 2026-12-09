import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import type { HireApplicationResponse } from '@jeeker/shared';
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
const LATER_JOB = '55555555-5555-4555-8555-555555555555';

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
  booking: HireApplicationResponse['booking'];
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
    user('dual', { types: ['client', 'worker'] }),
    user('c3', { idVerified: false }),
  ]),
  auth: new FakeAuthAdapter({ client: 'c1', other: 'c2', worker: 'w1', dual: 'dual', unverified: 'c3' }),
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
    resume(
      id: string,
      { token = 'client', key = 'resume', body }: { token?: string; key?: string | null; body?: object } = {},
    ) {
      return request(`/v1/bookings/${id}/checkout`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key !== null && { 'Idempotency-Key': key }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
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
    listBookings(token?: string) {
      return request('/v1/bookings', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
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
  job: {
    title: 'Paint a fence',
    starts_at: '2030-01-01T08:00:00.000Z',
    area: 'Claremont',
    address: '1 Fixture Street',
  },
  clientFirstName: 'Cleo',
  workerFirstName: 'Wade',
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
    const { fee_cents, total_cents, ...booking } = hired.body.booking;
    expect(result.body).toEqual({
      booking: {
        ...booking,
        ...(token === 'client' && { fee_cents, total_cents }),
        role: token,
        job: { ...application.job, address: null },
        other_party:
          token === 'client' ? { id: 'w1', first_name: 'Wade' } : { id: 'c1', first_name: 'Cleo' },
      },
    });
  },
);

test.each(['awaiting_payment', 'cancelled'] as const)(
  'the fake repository hides the address for %s bookings',
  async (status) => {
    const bookings = new InMemoryBookingRepository([application]);
    const hired = await bookings.hire(application.clientId, application.applicationId);
    if (typeof hired === 'string') throw new Error(hired);
    const row = bookings.bookings.get(hired.id)!;
    row.booking.status = status;
    for (const userId of [application.clientId, application.workerId]) {
      expect(await bookings.find(userId, hired.id)).toMatchObject({ booking: { status, job: { address: null } } });
    }
  },
);

test.each([
  ['awaiting_payment', null],
  ['cancelled', null],
  ['refunded', null],
  ['funded', application.job.address],
  ['marked_done', application.job.address],
  ['completed', application.job.address],
  ['disputed', application.job.address],
] as const)('restricts the address for %s bookings for both parties', async (status, address) => {
  const { bookings, getBooking, hire } = setup();
  const {
    body: {
      booking: { id },
    },
  } = await hire();
  const row = bookings.bookings.get(id)!;
  bookings.bookings.set(id, { ...row, booking: { ...row.booking, status } });
  for (const token of ['client', 'worker']) {
    const result = await getBooking(id, token);
    expect(result.status).toBe(200);
    expect(result.body.booking).toMatchObject({ status, job: { address } });
  }
});

test('FR-14 returns the current booking on repeated GETs with the same key', async () => {
  const { bookings, getBooking, hire } = setup();
  const hired = await hire();
  const id = hired.body.booking.id;
  const first = await getBooking(id, 'client', 'same-key');
  expect(first.status).toBe(200);
  expect(first.body.booking).toMatchObject(hired.body.booking);

  const fundedAt = '2026-12-09T12:30:00.000Z';
  const row = bookings.bookings.get(id)!;
  bookings.bookings.set(id, {
    ...row,
    booking: { ...row.booking, status: 'funded', funded_at: fundedAt },
  });
  const updated = await getBooking(id, 'client', 'same-key');
  expect(updated.status).toBe(200);
  expect(updated.body).toEqual({
    booking: { ...first.body.booking, status: 'funded', funded_at: fundedAt, job: application.job },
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

test('lists the caller’s bookings by job start with roles and no addresses', async () => {
  const laterStart = '2030-01-02T08:00:00.000Z';
  const laterJob = { ...application.job, title: 'Trim a hedge', starts_at: laterStart };
  const bookings = new InMemoryBookingRepository([
    application,
    {
      ...application,
      applicationId: SECOND,
      jobId: LATER_JOB,
      workerId: 'c2',
      workerFirstName: 'Alex',
      startsAt: laterStart,
      job: laterJob,
    },
  ]);
  const { hire, listBookings } = start({
    bookings,
    paymentProvider: new FakePaymentProvider('test-only-secret'),
  });
  const first = await hire(FIRST);
  const second = await hire(SECOND, { key: 'later' });
  expect([first.status, second.status]).toEqual([201, 201]);
  const { listBookings: listWithoutProvider } = start({ bookings });

  const expected = {
    status: 'awaiting_payment',
    price_cents: 100000,
    currency: 'ZAR',
  };
  const firstJob = { title: application.job.title, starts_at: application.job.starts_at };
  const client = await listBookings('client');
  expect(client.status).toBe(200);
  expect(client.headers.get('cache-control')).toBe('no-store');
  expect(client.body).toEqual({
    bookings: [
      {
        ...expected,
        id: second.body.booking.id,
        role: 'client',
        fee_cents: 15000,
        total_cents: 115000,
        job: { title: laterJob.title, starts_at: laterStart },
        other_party: { first_name: 'Alex' },
      },
      {
        ...expected,
        id: first.body.booking.id,
        role: 'client',
        fee_cents: 15000,
        total_cents: 115000,
        job: firstJob,
        other_party: { first_name: 'Wade' },
      },
    ],
  });
  const worker = await listWithoutProvider('worker');
  expect(worker.status).toBe(200);
  expect(worker.body).toEqual({
    bookings: [
      {
        ...expected,
        id: first.body.booking.id,
        role: 'worker',
        job: firstJob,
        other_party: { first_name: 'Cleo' },
      },
    ],
  });
});

test.each([
  [undefined, 401, 'unauthenticated'],
  ['unverified', 403, 'permission_denied'],
  ['client', 503, 'bookings_unavailable'],
] as const)('returns %s list failure with no-store', async (token, status, code) => {
  const result = await start().listBookings(token);
  expect(result.status).toBe(status);
  expect(result.body.error.code).toBe(code);
  expect(result.headers.get('cache-control')).toBe('no-store');
});

test.each([
  ['', 401, 'unauthenticated'],
  ['unverified', 403, 'permission_denied'],
  ['worker', 403, 'permission_denied'],
  ['dual', 403, 'forbidden'],
  ['other', 404, 'not_found'],
])('checkout checks access for token %j', async (token, status, code) => {
  const { bookings, hire, resume, checkout } = setup({ workerId: 'dual' });
  const hired = await hire();
  const find = vi.spyOn(bookings, 'find');
  const response = await resume(hired.body.booking.id, { token });
  expect(response.status).toBe(status);
  expect(response.body.error.code).toBe(code);
  if (code === 'permission_denied') {
    expect(response.body.error.details).toEqual({ permission: 'bookings.hire', level_required: 2 });
  }
  if (code === 'unauthenticated' || code === 'permission_denied') expect(find).not.toHaveBeenCalled();
  expect(checkout).toHaveBeenCalledTimes(1);
});

test.each([UNKNOWN, 'malformed'])('checkout returns 404 for %s', async (id) => {
  const { resume, checkout } = setup();
  const response = await resume(id);
  expect(response.status).toBe(404);
  expect(response.body.error.code).toBe('not_found');
  expect(checkout).not.toHaveBeenCalled();
});

test('checkout requires a key before reading the booking', async () => {
  const { bookings, resume } = setup();
  const find = vi.spyOn(bookings, 'find');
  const response = await resume(UNKNOWN, { key: null });
  expect(response.status).toBe(422);
  expect(response.body.error).toMatchObject({
    code: 'validation_failed', details: { field: 'idempotency_key' },
  });
  expect(find).not.toHaveBeenCalled();
});

test('checkout is unavailable without a provider', async () => {
  const { resume } = start({ bookings: new InMemoryBookingRepository([application]) });
  const response = await resume(UNKNOWN);
  expect(response.status).toBe(503);
  expect(response.body.error.code).toBe('bookings_unavailable');
  expect(response.headers.get('cache-control')).toBe('no-store');
});

test('checkout rejects a funded booking', async () => {
  const { bookings, hire, resume, checkout } = setup();
  const { body: { booking: { id } } } = await hire();
  bookings.bookings.get(id)!.booking.status = 'funded';
  const response = await resume(id);
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('invalid_state');
  expect(checkout).toHaveBeenCalledTimes(1);
});

test('checkout reports a provider failure and leaves the booking pending', async () => {
  const { bookings, hire, resume, checkout } = setup();
  const { body: { booking: { id } } } = await hire();
  checkout.mockRejectedValueOnce(new Error('Private provider failure'));
  const response = await resume(id);
  expect(response.status).toBe(502);
  expect(response.body.error.code).toBe('payment_provider_unavailable');
  expect(bookings.bookings.get(id)?.booking.status).toBe('awaiting_payment');
});

test('checkout reuses the hire session with stored amounts and replays the same request', async () => {
  const { bookings, hire, resume, checkout } = setup({}, 'https://web.example.test');
  const hired = await hire();
  const { id } = hired.body.booking;
  const before = structuredClone(bookings.bookings);
  const opts = { body: { amount: { cents: 1, currency: 'USD' } } };
  const first = await resume(id, opts);
  const replay = await resume(id, opts);
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('no-store');
  expect(first.body).toEqual({ checkout_url: hired.body.checkout_url });
  expect(replay.status).toBe(200);
  expect(replay.body).toEqual(first.body);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect(checkout).toHaveBeenCalledTimes(2);
  expect(checkout).toHaveBeenLastCalledWith({
    reference: id,
    amount: { cents: 115000, currency: 'ZAR' },
    idempotencyKey: `checkout:${id}`,
    returnUrl: `https://web.example.test/bookings/${id}/payment`,
  });
  // The fake rejects a second hold for this reference. It returns the original checkout object.
  expect(await checkout.mock.results[1]!.value).toBe(await checkout.mock.results[0]!.value);
  expect(bookings.bookings).toEqual(before);
});
