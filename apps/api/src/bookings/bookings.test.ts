import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import { PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_READ_TTL_SECONDS, type Booking, type BookingReview, type BookingStatus, type HireApplicationResponse } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { UserAccount } from '../accounts/user.repository';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { createApiServer } from '../server';
import { anotherPng, expectNoUploadMetadata, png as PNG_BYTES, pngWithMetadata } from '../testing/uploads';
import { InMemoryBookingRepository } from './booking.repository.fake';
import { appReturnBase } from './booking.service';

const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '33333333-3333-4333-8333-333333333333';
const JOB = '44444444-4444-4444-8444-444444444444';
const LATER_JOB = '55555555-5555-4555-8555-555555555555';

const user = (id: string, over: Partial<UserAccount> = {}): UserAccount => ({
  id,
  types: ['client'],
  idVerified: true,
  phone: `fixture:${id}`,
  emailVerified: true,
  hasPayoutAccount: false,
  adminLevel: null,
  suspended: false,
  detailsComplete: true,
  ...over,
});

interface Body {
  booking: HireApplicationResponse['booking'] & {
    marked_done_at?: string;
    auto_release_at?: string;
    review?: Booking['review'];
    proof_photos?: { id: string; url: string }[];
  };
  review?: BookingReview;
  id?: string;
  url?: string;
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
    user('w2', { types: ['worker'] }),
    user('unverified-worker', { types: ['worker'], idVerified: false }),
    user('c3', { idVerified: false }),
    user('suspended', { suspended: true }),
  ]),
  auth: new FakeAuthAdapter({
    client: 'c1', suspended: 'suspended', other: 'c2', worker: 'w1', dual: 'dual', stranger: 'w2', unverified: 'c3', trainee: 'unverified-worker',
  }),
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
      { token = 'client', key = 'hire', body }: { token?: string; key?: string | null; body?: unknown } = {},
    ) {
      return request(`/v1/applications/${id}/hire`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(key !== null && { 'Idempotency-Key': key }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    },
    resume(
      id: string,
      { token = 'client', key = 'resume', body }: { token?: string; key?: string | null; body?: unknown } = {},
    ) {
      return request(`/v1/bookings/${id}/checkout`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key !== null && { 'Idempotency-Key': key }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    },
    markDone(id: string, { token = 'worker', key = 'mark-done' }: { token?: string; key?: string | null } = {}) {
      return request(`/v1/bookings/${id}/mark-done`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key !== null && { 'Idempotency-Key': key }),
        },
      });
    },
    confirm(id: string, { token = 'dual', key = 'confirm' }: { token?: string; key?: string | null } = {}) {
      return request(`/v1/bookings/${id}/confirm`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key !== null && { 'Idempotency-Key': key }),
        },
      });
    },
    proof(
      id: string,
      { token = 'worker', key = 'proof', bytes = PNG_BYTES, type = 'image/png' }:
        { token?: string; key?: string | null; bytes?: Buffer<ArrayBuffer>; type?: string } = {},
    ) {
      return request(`/v1/bookings/${id}/proof-photos`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(key !== null && { 'Idempotency-Key': key }),
          'Content-Type': type,
        },
        body: bytes,
      });
    },
    dispute(id: string, reason: string, token: string, key: string | null = 'dispute', photos?: string[]) {
      return request(`/v1/bookings/${id}/dispute`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
          ...(key !== null && { 'Idempotency-Key': key }) },
        body: JSON.stringify({ reason, photos }),
      });
    },
    disputePhoto(id: string, token: string, key: string | null = 'dispute-photo', bytes = PNG_BYTES) {
      return request(`/v1/bookings/${id}/dispute-photos`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png',
          ...(key !== null && { 'Idempotency-Key': key }) },
        body: bytes,
      });
    },
    review(id: string, token: string, key: string | null, body: unknown = { stars: 5 }) {
      return request(`/v1/bookings/${id}/review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(key !== null && { 'Idempotency-Key': key }),
        },
        body: JSON.stringify(body),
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
    cancellationQuote(id: string, token?: string, method = 'GET') {
      return request(`/v1/bookings/${id}/cancellation-quote`, {
        method, headers: token ? { Authorization: `Bearer ${token}` } : {},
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
  clientPhone: '+12025550101',
  workerPhone: '+12025550102',
} as const;

function setup(
  changes: Partial<ConstructorParameters<typeof InMemoryBookingRepository>[0][number]> = {},
  allowedOrigin?: string,
  appReturnUrl?: string,
  users = accounts.users,
) {
  const bookings = new InMemoryBookingRepository([
    { ...application, ...changes },
    { ...application, applicationId: SECOND, workerId: 'w2' },
  ], users);
  const paymentProvider = new FakePaymentProvider('test-only-secret');
  const checkout = vi.spyOn(paymentProvider, 'createCheckout');
  return { bookings, checkout, ...start({ bookings, paymentProvider, allowedOrigin, appReturnUrl, users }) };
}

test.each(['client', 'worker'] as const)('hire requires a verified address for the %s', async (party) => {
  const users = new InMemoryUserRepository([
    user('c1', { emailVerified: party !== 'client' }),
    user('w1', { types: ['worker'], emailVerified: party !== 'worker' }),
  ]);
  const { hire, checkout, bookings } = setup({}, undefined, undefined, users);
  const result = await hire();
  expect(result.status).toBe(403);
  expect(result.body.error).toMatchObject({
    code: 'email_unverified',
    ...(party === 'worker' && { details: { party: 'worker' } }),
  });
  expect(bookings.bookings.size).toBe(0);
  expect(checkout).not.toHaveBeenCalled();
});

test('a hire replay keeps working while the worker confirms a new address', async () => {
  const users = new InMemoryUserRepository([
    user('c1', { emailVerified: true }),
    user('w1', { types: ['worker'], emailVerified: true, email: 'worker@example.net' }),
  ]);
  const { hire, checkout, bookings } = setup({}, undefined, undefined, users);
  expect((await hire()).status).toBe(201);
  expect(await users.saveEmail('w1', 'changed@example.net', async () => {})).toBe(true);
  const response = await hire();
  expect(response.status).toBe(201);
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledOnce();
});

test.each(['client', 'worker'] as const)('hire and checkout require a phone for the %s', async (party) => {
  const client = user('c1', { phone: application.clientPhone });
  const worker = user('w1', { types: ['worker'], phone: application.workerPhone });
  const users = new InMemoryUserRepository([client, worker]);
  const { hire, resume, checkout, bookings } = setup({}, undefined, undefined, users);
  const missing = party === 'client' ? client : worker;
  const originalPhone = missing.phone;
  const expected = { code: 'phone_required', ...(party === 'worker' && { details: { party: 'worker' } }) };

  missing.phone = null;
  const deniedHire = await hire();
  expect(deniedHire.status).toBe(403);
  expect(deniedHire.body.error).toMatchObject(expected);
  expect(bookings.bookings.size).toBe(0);
  expect(checkout).not.toHaveBeenCalled();

  missing.phone = originalPhone;
  const hired = await hire();
  expect(hired.status).toBe(201);
  missing.phone = null;
  const deniedCheckout = await resume(hired.body.booking.id);
  expect(deniedCheckout.status).toBe(403);
  expect(deniedCheckout.body.error).toMatchObject(expected);
  expect(checkout).toHaveBeenCalledOnce();
});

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
      expires_at: expect.any(String),
      funded_at: null,
    },
    checkout_url: `https://payments.example.test/checkout/${id}`,
  });
  expect(bookings.bookings.size).toBe(1);
  expect(checkout).toHaveBeenCalledExactlyOnceWith({
    reference: id,
    amount: { cents: 115000, currency: 'ZAR' },
    idempotencyKey: `checkout:${id}`,
    expiresAt: result.body.booking.expires_at,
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

test.each(['awaiting_payment', 'cancelled'] as const)(
  'the same hire key does not replay checkout for an expired %s booking',
  async (status) => {
    const { hire, bookings, checkout } = setup();
    const hired = await hire();
    expect(hired.status).toBe(201);
    const { booking } = bookings.bookings.get(hired.body.booking.id)!;
    booking.expires_at = '2000-01-01T00:00:00.000Z';
    booking.status = status;

    const replay = await hire();
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('payment_window_closed');
    expect(replay.body.checkout_url).toBeUndefined();
    expect(checkout).toHaveBeenCalledTimes(1);
  },
);

test('a fresh hire key can rehire the same applicant after expiry', async () => {
  const { hire, bookings } = setup();
  const hired = await hire();
  expect(hired.status).toBe(201);
  const { booking } = bookings.bookings.get(hired.body.booking.id)!;
  booking.expires_at = '2000-01-01T00:00:00.000Z';
  booking.status = 'cancelled';

  const rehired = await hire(FIRST, { key: 'rehire' });
  expect(rehired.status).toBe(201);
  expect(rehired.body.booking.id).not.toBe(booking.id);
  expect(booking.status).toBe('cancelled');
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
  [FIRST, 'unverified', 403, 'id_not_verified'],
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
    { booking: { status: 'awaiting_payment', expires_at: expect.any(String) } },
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
  const bookings = new InMemoryBookingRepository([application], accounts.users);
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
    expiresAt: result.body.booking.expires_at,
    returnUrl,
  });
  expect(new URL(result.body.checkout_url!).searchParams.get('return')).toBe(returnUrl);
});

test('return_to: return_to app sends the app return URL, with or without a web origin', async () => {
  for (const origin of [undefined, 'https://jeeker.example.test']) {
    const { hire, resume, checkout } = setup({}, origin);
    const hired = await hire(FIRST, { body: { return_to: 'app' } });
    expect(hired.status).toBe(201);
    const id = hired.body.booking.id;
    const returnUrl = `jeeker://bookings/${id}/payment`;
    expect(checkout.mock.calls[0]![0].returnUrl).toBe(returnUrl);
    expect(new URL(hired.body.checkout_url!).searchParams.get('return')).toBe(returnUrl);
    const resumed = await resume(id, { body: { return_to: 'app' } });
    expect(resumed.status).toBe(200);
    expect(checkout.mock.calls[1]![0].returnUrl).toBe(returnUrl);
  }
});

test('return_to: a configured APP_RETURN_URL is normalised and used', async () => {
  const { hire, checkout } = setup({}, undefined, 'exp://127.0.0.1:8081/--');
  const result = await hire(FIRST, { body: { return_to: 'app' } });
  expect(checkout.mock.calls[0]![0].returnUrl).toBe(`exp://127.0.0.1:8081/--/bookings/${result.body.booking.id}/payment`);
});

test('return_to: APP_RETURN_URL must be an app scheme', () => {
  expect(appReturnBase()).toBe('jeeker://');
  expect(appReturnBase('exp://127.0.0.1:8081/--')).toBe('exp://127.0.0.1:8081/--/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://evil.example', 'nope', 'jeeker:', 'file:///tmp/x', 'blob://x'])
    expect(() => appReturnBase(bad)).toThrow();
});

test('return_to: return_to web, or no body, keeps the web return URL', async () => {
  const { hire, checkout } = setup({}, 'https://jeeker.example.test');
  const result = await hire(FIRST, { body: { return_to: 'web' } });
  expect(checkout.mock.calls[0]![0].returnUrl).toBe(`https://jeeker.example.test/bookings/${result.body.booking.id}/payment`);
});

test.each(['evil', 'https://x', 5, null, ['app']])('return_to: rejects return_to %j', async (value) => {
  const { bookings, hire, resume } = setup();
  const result = await hire(FIRST, { body: { return_to: value } });
  expect(result.status).toBe(422);
  expect(result.body.error.code).toBe('validation_failed');
  expect(result.body.error.details?.field).toBe('return_to');
  expect(bookings.bookings.size).toBe(0);
  const hired = await hire(SECOND, { key: 'second' });
  const resumed = await resume(hired.body.booking.id, { body: { return_to: value } });
  expect(resumed.status).toBe(422);
  expect(resumed.body.error.details?.field).toBe('return_to');
});

test('return_to: the same key with a different return_to is an idempotency conflict', async () => {
  const { hire, resume } = setup();
  const hired = await hire(FIRST, { body: { return_to: 'app' } });
  const changed = await hire(FIRST, { body: { return_to: 'web' } });
  expect(changed.status).toBe(409);
  expect(changed.body.error.code).toBe('idempotency_conflict');
  await resume(hired.body.booking.id, { body: { return_to: 'app' } });
  const other = await resume(hired.body.booking.id, { body: { return_to: 'web' } });
  expect(other.body.error.code).toBe('idempotency_conflict');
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
        application_id: application.applicationId,
        original_starts_at: application.startsAt,
        review: { mine: null, theirs: null, window_ends_at: null },
        ...(token === 'client' && { fee_cents, total_cents }),
        marked_done_at: null,
        auto_release_at: null,
        proof_photos: [],
        dispute: null,
        contact: null,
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
    const bookings = new InMemoryBookingRepository([application], accounts.users);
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
  ['awaiting_payment', false, false],
  ['cancelled', true, false],
  ['refunded', true, false],
  ['funded', false, false],
  ['marked_done', false, false],
  ['completed', false, false],
  ['disputed', false, false],
  ['funded', true, true],
  ['marked_done', true, true],
  ['completed', true, true],
  ['disputed', true, true],
] as const)('NFR-08 and FR-21 booking address and contact for %s with funded timestamp %s', async (status, funded, showDetails) => {
  const { bookings, getBooking, hire } = setup();
  const hired = await hire();
  expect(JSON.stringify(hired.body)).not.toContain(application.workerPhone);
  const { id } = hired.body.booking;
  const row = bookings.bookings.get(id)!;
  row.booking.status = status;
  row.booking.funded_at = funded ? '2026-12-09T12:30:00.000Z' : null;
  for (const [token, first_name, phone, ownPhone] of [
    ['client', application.workerFirstName, application.workerPhone, application.clientPhone],
    ['worker', application.clientFirstName, application.clientPhone, application.workerPhone],
  ]) {
    const result = await getBooking(id, token);
    expect(result.status).toBe(200);
    expect(result.body.booking).toMatchObject({
      status,
      job: { address: showDetails && (token === 'client' || status !== 'completed') ? application.job.address : null },
      contact: showDetails ? { first_name, phone } : null,
    });
    expect(JSON.stringify(result.body)).not.toContain(ownPhone);
    if (!showDetails) expect(JSON.stringify(result.body)).not.toContain(phone);
  }
});

test('NFR-08 denies the funded address to a non-hired applicant, another worker and an anonymous caller', async () => {
  const { bookings, getBooking, hire } = setup();
  const { body: { booking: { id } } } = await hire();
  const row = bookings.bookings.get(id)!;
  row.booking.status = 'funded';
  row.booking.funded_at = '2026-12-09T12:30:00.000Z';

  for (const [token, status] of [['stranger', 404], ['trainee', 404], [undefined, 401]] as const) {
    const result = await getBooking(id, token);
    expect(result.status).toBe(status);
    expect(result.body).not.toHaveProperty('booking');
    expect(JSON.stringify(result.body)).not.toContain(application.job.address);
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
    booking: {
      ...first.body.booking, status: 'funded', funded_at: fundedAt, job: application.job,
      contact: { first_name: application.workerFirstName, phone: application.workerPhone },
    },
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
  ['an unverified party', { idVerified: false }, 'id_not_verified'],
  ['an admin-only party', { types: [], adminLevel: 'support' }, 'permission_denied'],
] satisfies [string, Partial<UserAccount>, string][])(
  'FR-14 refuses %s with the permission error shape',
  async (_label, changes, expectedCode) => {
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
        code: expectedCode,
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
  ], accounts.users);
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
  expect(JSON.stringify(client.body)).not.toContain(application.workerPhone);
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
  expect(JSON.stringify(worker.body)).not.toContain(application.clientPhone);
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
  ['unverified', 403, 'id_not_verified'],
  ['client', 503, 'bookings_unavailable'],
] as const)('returns %s list failure with no-store', async (token, status, code) => {
  const result = await start().listBookings(token);
  expect(result.status).toBe(status);
  expect(result.body.error.code).toBe(code);
  expect(result.headers.get('cache-control')).toBe('no-store');
});

test.each([
  ['', 401, 'unauthenticated'],
  ['unverified', 403, 'id_not_verified'],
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
  if (code === 'permission_denied' || code === 'id_not_verified') {
    expect(response.body.error.details).toEqual({ permission: 'bookings.hire', level_required: 2 });
  }
  if (code === 'unauthenticated' || code === 'permission_denied' || code === 'id_not_verified') expect(find).not.toHaveBeenCalled();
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
  const { resume } = start({ bookings: new InMemoryBookingRepository([application], accounts.users) });
  const response = await resume(UNKNOWN);
  expect(response.status).toBe(503);
  expect(response.body.error.code).toBe('bookings_unavailable');
  expect(response.headers.get('cache-control')).toBe('no-store');
});

test('checkout rejects a funded booking', async () => {
  const { bookings, hire, resume, checkout } = setup();
  const { body: { booking: { id } } } = await hire();
  bookings.bookings.get(id)!.booking.status = 'funded';
  bookings.bookings.get(id)!.booking.expires_at = '2000-01-01T00:00:00.000Z';
  const response = await resume(id);
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('invalid_state');
  expect(checkout).toHaveBeenCalledTimes(1);
});

test.each(['awaiting_payment', 'cancelled'] as const)('checkout rejects an expired %s booking', async (status) => {
  const { bookings, hire, resume, checkout } = setup();
  const { body: { booking: { id } } } = await hire();
  const { booking } = bookings.bookings.get(id)!;
  booking.status = status;
  booking.expires_at = '2000-01-01T00:00:00.000Z';

  const response = await resume(id);
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('payment_window_closed');
  expect(checkout).toHaveBeenCalledTimes(1);
});

test('checkout does not replay the provider link after the payment window closes', async () => {
  const { bookings, hire, resume, checkout } = setup();
  const { body: { booking: { id } } } = await hire();
  expect((await resume(id)).status).toBe(200);
  bookings.bookings.get(id)!.booking.expires_at = '2000-01-01T00:00:00.000Z';

  const response = await resume(id);
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('payment_window_closed');
  expect(checkout).toHaveBeenCalledTimes(2);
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
    expiresAt: hired.body.booking.expires_at,
    returnUrl: `https://web.example.test/bookings/${id}/payment`,
  });
  // The fake rejects a second hold for this reference. It returns the original checkout object.
  expect(await checkout.mock.results[1]!.value).toBe(await checkout.mock.results[0]!.value);
  expect(bookings.bookings).toEqual(before);
});

async function completionSetup({
  startsAt = '2026-01-01T08:00:00.000Z',
  status = 'funded',
  clientId = 'dual',
  workerId = 'w1',
}: {
  startsAt?: string;
  status?: BookingStatus;
  clientId?: string;
  workerId?: string;
} = {}) {
  const bookings = new InMemoryBookingRepository([
    { ...application, clientId, workerId, startsAt, job: { ...application.job, starts_at: startsAt } },
  ], accounts.users);
  const hired = await bookings.hire(clientId, FIRST);
  if (typeof hired === 'string') throw new Error(hired);
  bookings.bookings.get(hired.id)!.booking.status = status;
  const storage = new FakeStorageAdapter();
  const transaction = vi.fn(async () => { throw new Error('Unexpected system database access'); });
  return {
    id: hired.id,
    bookings,
    storage,
    put: vi.spyOn(storage, 'put'),
    sign: vi.spyOn(storage, 'signedReadUrl'),
    transaction,
    ...start({ bookings, storage, systemDb: { transaction } }),
  };
}

test('confirm checks authentication, permission and key before reading a booking', async () => {
  const { id, bookings, confirm, transaction } = await completionSetup({ status: 'marked_done' });
  const read = vi.spyOn(bookings, 'find');
  for (const [token, status, code] of [
    ['', 401, 'unauthenticated'],
    ['worker', 403, 'permission_denied'],
    ['unverified', 403, 'id_not_verified'],
    ['dual', 422, 'validation_failed'],
  ] as const) {
    const result = await confirm(id, { token, key: null });
    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe(code);
  }
  expect(read).not.toHaveBeenCalled();
  expect(transaction).not.toHaveBeenCalled();
});

test('confirm hides bookings from outsiders and forbids the assigned worker', async () => {
  const { id, confirm, transaction } = await completionSetup({ status: 'marked_done', clientId: 'c1', workerId: 'dual' });
  const [missing, hidden, forbidden] = await Promise.all([
    confirm(UNKNOWN, { token: 'client' }),
    confirm(id, { token: 'other' }),
    confirm(id, { token: 'dual' }),
  ]);
  expect(missing.status).toBe(404);
  expect(hidden.status).toBe(404);
  expect(missing.body.error.code).toBe('not_found');
  expect(hidden.body.error).toEqual(missing.body.error);
  expect(forbidden.status).toBe(403);
  expect(forbidden.body.error.code).toBe('forbidden');
  expect(transaction).not.toHaveBeenCalled();
});

test.each(['awaiting_payment', 'funded', 'disputed', 'cancelled', 'completed'] as const)(
  'confirm rejects a booking with status %s',
  async (status) => {
    const { id, confirm, transaction } = await completionSetup({ status });
    const result = await confirm(id);
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('invalid_state');
    expect(transaction).not.toHaveBeenCalled();
  },
);

test.each(['markDone', 'proof'] as const)(
  '%s checks the role and account level before looking up a booking',
  async (operation) => {
    const fixture = await completionSetup();
    const read = vi.spyOn(fixture.bookings, operation === 'markDone' ? 'find' : 'checkProofUpload');
    for (const [token, status, code] of [
      ['', 401, 'unauthenticated'],
      ['client', 403, 'permission_denied'],
      ['trainee', 403, 'id_not_verified'],
    ] as const) {
      const result = await fixture[operation](fixture.id, { token, key: null });
      expect(result.status).toBe(status);
      expect(result.body.error.code).toBe(code);
    }
    expect(read).not.toHaveBeenCalled();
    expect(fixture.put).not.toHaveBeenCalled();
  },
);

test.each(['markDone', 'proof'] as const)('%s requires a key before accessing booking data', async (operation) => {
  const fixture = await completionSetup();
  const read = vi.spyOn(fixture.bookings, operation === 'markDone' ? 'find' : 'checkProofUpload');
  const result = await fixture[operation](fixture.id, { key: null });
  expect(result.status).toBe(422);
  expect(result.body.error).toMatchObject({
    code: 'validation_failed',
    details: { field: 'idempotency_key' },
  });
  expect(read).not.toHaveBeenCalled();
  expect(fixture.put).not.toHaveBeenCalled();
});

test.each(['markDone', 'proof'] as const)(
  '%s hides booking info from another worker and refuses the visible client',
  async (operation) => {
    const fixture = await completionSetup();
    const [missing, hidden, forbidden] = await Promise.all([
      fixture[operation](UNKNOWN),
      fixture[operation](fixture.id, { token: 'stranger' }),
      fixture[operation](fixture.id, { token: 'dual' }),
    ]);
    expect(missing.status).toBe(404);
    expect(hidden.status).toBe(404);
    expect(missing.body.error.code).toBe('not_found');
    expect(hidden.body.error).toEqual(missing.body.error);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('forbidden');
    expect(fixture.put).not.toHaveBeenCalled();
  },
);

test('a future start rejects mark-done with a retryable error', async () => {
  const fixture = await completionSetup({ startsAt: '2099-01-01T08:00:00.000Z' });
  const result = await fixture.markDone(fixture.id);
  expect(result.status).toBe(409);
  expect(result.body.error).toMatchObject({ code: 'invalid_state', details: { reason: 'not_started' } });
  const retry = await fixture.markDone(fixture.id);
  expect(retry.status).toBe(409);
  expect(retry.headers.has('idempotency-replayed')).toBe(false);
});

test('mark-done refuses a booking awaiting payment, then the same key can succeed after funding', async () => {
  const fixture = await completionSetup({ status: 'awaiting_payment' });
  const result = await fixture.markDone(fixture.id);
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('invalid_state');
  fixture.bookings.bookings.get(fixture.id)!.booking.status = 'funded';
  expect((await fixture.markDone(fixture.id)).status).toBe(200);
});

test('mark-done returns the worker booking and release time, and replays the successful transition', async () => {
  const { id, markDone, getBooking } = await completionSetup();
  const [first, replay] = await Promise.all([markDone(id), markDone(id)]);
  expect([first.status, replay.status]).toEqual([200, 200]);
  expect([first, replay].filter(({ headers }) => headers.get('idempotency-replayed') === 'true')).toHaveLength(1);
  expect(replay.body).toEqual(first.body);
  expect(first.body.booking).toMatchObject({
    id,
    status: 'marked_done',
    role: 'worker',
    marked_done_at: expect.any(String),
    auto_release_at: expect.any(String),
  });
  const { marked_done_at: markedDoneAt, auto_release_at: autoReleaseAt } = first.body.booking;
  expect(Date.parse(autoReleaseAt!) - Date.parse(markedDoneAt!)).toBe(48 * 60 * 60 * 1000);
  expect((await getBooking(id, 'dual')).body.booking).toMatchObject({
    status: 'marked_done',
    marked_done_at: markedDoneAt,
    auto_release_at: autoReleaseAt,
  });
  const fresh = await markDone(id, { key: 'fresh' });
  expect(fresh.status).toBe(409);
  expect(fresh.body.error.code).toBe('invalid_state');
});

test('mark-done replay reads the current booking without applying the transition twice', async () => {
  const { id, bookings, markDone } = await completionSetup();
  const update = vi.spyOn(bookings, 'markDone');
  expect((await markDone(id)).status).toBe(200);
  bookings.bookings.get(id)!.booking.status = 'completed';

  const replay = await markDone(id);
  expect(replay.status).toBe(200);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect(replay.body.booking.status).toBe('completed');
  expect(update).toHaveBeenCalledTimes(1);
});

test.each(['rescheduled', 'disputed'] as const)('mark-done reports the current state after a rejected update (%s)', async (change) => {
  const { id, bookings, markDone } = await completionSetup();
  const find = bookings.find.bind(bookings);
  vi.spyOn(bookings, 'markDone').mockImplementationOnce(async () => {
    if (change === 'disputed') bookings.bookings.get(id)!.booking.status = 'disputed';
    else vi.spyOn(bookings, 'find').mockImplementationOnce(async (userId, bookingId) => {
      const record = (await find(userId, bookingId))!;
      record.booking.job.starts_at = '2099-01-01T08:00:00.000Z';
      return record;
    });
    return 'invalid_state';
  });

  const result = await markDone(id);
  expect(result.status).toBe(409);
  expect(result.body.error).toMatchObject({ code: 'invalid_state' });
  expect(result.body.error.details?.reason).toBe(change === 'rescheduled' ? 'not_started' : undefined);
});

test.each(['returned rejection', 'thrown rejection', 'cleanup failure'] as const)(
  'proof upload attempts cleanup after a failed insert (%s)',
  async (failure) => {
    const { id, proof, put, sign, storage, bookings } = await completionSetup();
    const deleted = vi.spyOn(storage, 'delete');
    if (failure === 'cleanup failure') deleted.mockRejectedValueOnce(new Error('Cleanup failed'));
    vi.spyOn(bookings, 'addProofPhoto').mockImplementationOnce(async (_user, _id, _photo, store) => {
      await store?.();
      if (failure === 'thrown rejection') throw new Error('Insert failed');
      return 'invalid_state';
    });

    const result = await proof(id);
    expect(result.status).toBe(failure === 'thrown rejection' ? 500 : 409);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.invocationCallOrder[0]).toBeLessThan(deleted.mock.invocationCallOrder[0]!);
    expect(deleted).toHaveBeenCalledExactlyOnceWith(put.mock.calls[0]![0]);
    expect(sign).not.toHaveBeenCalled();
  },
);

test('proof upload requires storage while detail reads still work without it', async () => {
  const { id, bookings } = await completionSetup();
  const api = start({ bookings });
  const upload = await api.proof(id);
  expect(upload.status).toBe(503);
  expect(upload.body.error.code).toBe('storage_unavailable');
  const read = await api.getBooking(id, 'worker');
  expect(read.status).toBe(200);
  expect(read.body.booking.proof_photos).toEqual([]);
});

test.each([
  ['unsupported content', Buffer.from('not an image'), 'image/png', 415, 'unsupported_media_type'],
  ['mismatched media', PNG_BYTES, 'image/jpeg', 415, 'unsupported_media_type'],
  ['too much data', Buffer.alloc(PROFILE_PHOTO_MAX_BYTES + 1), 'image/png', 413, 'payload_too_large'],
] as const)('proof upload rejects %s before writing storage', async (_label, bytes, type, status, code) => {
  const { id, proof, put } = await completionSetup();
  const result = await proof(id, { bytes, type });
  expect(result.status).toBe(status);
  expect(result.body.error.code).toBe(code);
  expect(put).not.toHaveBeenCalled();
});

test.each(['awaiting_payment', 'marked_done', 'completed'] as const)(
  'proof upload does not store images for %s bookings',
  async (status) => {
    const { id, proof, put } = await completionSetup({ status });
    const result = await proof(id, { bytes: Buffer.from('unread image'), type: 'text/plain' });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('invalid_state');
    expect(put).not.toHaveBeenCalled();
  },
);

test('stores booking proof without its recorded metadata', async () => {
  const { id, proof, put } = await completionSetup();
  expect((await proof(id, { bytes: pngWithMetadata })).status).toBe(201);
  expect(put).toHaveBeenCalledOnce();
  expectNoUploadMetadata(put.mock.calls[0]![1]);
});

test('proof upload replays once and both parties can read fresh signed proof links', async () => {
  const { id, proof, getBooking, put, sign } = await completionSetup();
  const [upload, replay] = await Promise.all([proof(id), proof(id)]);
  expect([upload.status, replay.status]).toEqual([201, 201]);
  expect([upload, replay].filter(({ headers }) => headers.get('idempotency-replayed') === 'true')).toHaveLength(1);
  expect(typeof upload.body.id).toBe('string');
  expect(typeof upload.body.url).toBe('string');
  expect(replay.body.id).toBe(upload.body.id);
  expect(put).toHaveBeenCalledTimes(1);
  const [storedPath, storedBytes, type] = put.mock.calls[0]!;
  expect(storedPath).toMatch(new RegExp(`^bookings/${id}/proof/[a-f0-9-]{36}\\.png$`));
  expect(storedBytes).toEqual(PNG_BYTES);
  expect(type).toBe('image/png');

  const changed = await proof(id, { bytes: anotherPng });
  expect(changed.status).toBe(409);
  expect(changed.body.error.code).toBe('idempotency_conflict');

  expect(sign).toHaveBeenCalledTimes(2);
  const laterReplay = await proof(id);
  expect(laterReplay.body.id).toBe(upload.body.id);
  expect(sign).toHaveBeenCalledTimes(3);
  expect(put).toHaveBeenCalledTimes(1);

  sign.mockClear();
  for (const token of ['worker', 'dual']) {
    const result = await getBooking(id, token);
    expect(result.status).toBe(200);
    expect(result.body.booking.proof_photos?.map(({ id: photoId }) => photoId)).toEqual([upload.body.id]);
    expect(result.body.booking.proof_photos?.every(({ url }) => typeof url === 'string')).toBe(true);
  }
  expect(sign.mock.calls).toEqual([
    [storedPath, PROFILE_PHOTO_READ_TTL_SECONDS],
    [storedPath, PROFILE_PHOTO_READ_TTL_SECONDS],
  ]);
  expect((await getBooking(id, 'stranger')).status).toBe(404);
  expect(sign).toHaveBeenCalledTimes(2);
});

test('a sixth proof photo is refused before writing storage', async () => {
  const { id, proof, put } = await completionSetup();
  for (let index = 0; index < 5; index += 1) {
    expect((await proof(id, { key: `proof-${index}` })).status).toBe(201);
  }
  const replay = await proof(id, { key: 'proof-0' });
  expect(replay.status).toBe(201);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  const result = await proof(id, { key: 'sixth', bytes: Buffer.from('unread image'), type: 'text/plain' });
  expect(result.status).toBe(409);
  expect(result.body.error).toMatchObject({ code: 'invalid_state', details: { reason: 'photo_limit' } });
  expect(put).toHaveBeenCalledTimes(5);
});

test('booking detail stays readable when photo signing is unavailable', async () => {
  const fixture = await completionSetup();
  expect((await fixture.proof(fixture.id)).status).toBe(201);
  fixture.sign.mockRejectedValueOnce(Object.assign(new Error('private object details'), { code: 'EACCES' }));
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const result = await fixture.getBooking(fixture.id, 'dual');
    expect(result.status).toBe(200);
    expect(result.body.booking.proof_photos).toEqual([]);
    expect(warning).toHaveBeenCalledExactlyOnceWith('Booking proof URL signing failed');
  } finally {
    warning.mockRestore();
  }
});

test('stores a dispute photo without its recorded metadata', async () => {
  const { bookings, hire } = setup();
  const { body: { booking: { id } } } = await hire();
  const saved = bookings.bookings.get(id)!;
  saved.booking.status = 'funded';
  saved.booking.funded_at = new Date().toISOString();
  const storage = new FakeStorageAdapter();
  const put = vi.spyOn(storage, 'put');
  const { disputePhoto } = start({ bookings, storage });
  expect((await disputePhoto(id, 'worker', 'dispute-photo', pngWithMetadata)).status).toBe(201);
  expect(put).toHaveBeenCalledOnce();
  expectNoUploadMetadata(put.mock.calls[0]![1]);
});

test.each(['client', 'worker'])('a funded booking party (%s) can dispute once and retry safely', async (token) => {
  const { bookings, hire } = setup();
  const { body: { booking: { id } } } = await hire();
  const saved = bookings.bookings.get(id)!;
  saved.booking.status = 'funded';
  saved.booking.funded_at = new Date().toISOString();
  const storage = new FakeStorageAdapter();
  const { dispute, disputePhoto, getBooking } = start({ bookings, storage });
  const reason = 'The agreed work was not completed.';
  expect((await dispute(id, reason, 'other')).status).toBe(404);
  expect((await dispute('bad-id', reason, token)).status).toBe(404);
  expect((await dispute(id, reason, token, null)).status).toBe(422);
  expect((await dispute(id, ' short ', token)).status).toBe(422);
  expect((await dispute(id, reason, token, 'too-many', Array(6).fill('key'))).status).toBe(422);
  expect((await dispute(id, reason, token, 'foreign', ['private/unrelated.jpg'])).status).toBe(422);

  expect((await disputePhoto(id, 'other')).status).toBe(404);
  expect((await disputePhoto(id, token, null)).status).toBe(422);
  const photo = await disputePhoto(id, token);
  expect(photo.status).toBe(201);
  const key = (photo.body as unknown as { key: string }).key;
  const other = token === 'client' ? 'worker' : 'client';
  expect((await dispute(id, reason, other, 'foreign-photo', [key])).status).toBe(422);

  const results = await Promise.all([
    dispute(id, `  ${reason}  `, token, 'submit', [key]),
    dispute(id, `  ${reason}  `, token, 'submit', [key]),
  ]);
  expect(results.map((result) => result.status)).toEqual([201, 201]);
  expect(results[1]!.body).toEqual(results[0]!.body);
  const raised_by = token === 'client' ? 'c1' : 'w1';
  expect(results[0]!.body).toMatchObject({
    dispute: { id: expect.any(String), booking_id: id, raised_by, reason, photos: [key], status: 'open', created_at: expect.any(String) },
  });
  expect((await dispute(id, reason, other, 'second')).body.error.code).toBe('already_disputed');
  for (const party of [token, other]) {
    const result = await getBooking(id, party);
    expect(result.body.booking.status).toBe('disputed');
    expect(result.body.booking).toHaveProperty('dispute', {
      raised_by, reason, status: 'open', created_at: expect.any(String),
    });
  }
});

test('an awaiting-payment booking cannot be disputed', async () => {
  const { bookings, hire } = setup();
  const { body: { booking: { id } } } = await hire();
  const result = await start({ bookings }).dispute(id, 'The work was not completed.', 'client');
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('not_disputable');
});

test('FR-17 quotes the authenticated party without touching payment or booking state', async () => {
  let now = Date.parse('2029-12-31T12:00:00Z');
  const bookings = new InMemoryBookingRepository([{
    ...application, job: { ...application.job, starts_at: '2030-01-02T08:00:00Z' },
  }], accounts.users);
  const hired = await bookings.hire('c1', FIRST);
  if (typeof hired === 'string') throw new Error(hired);
  const stored = bookings.bookings.get(hired.id)!.booking;
  const { cancellationQuote } = start({ bookings, now: () => now });
  const expectedError = { error: { code: 'not_cancellable' } };
  const unpaid = await cancellationQuote(hired.id, 'client');
  expect(unpaid.status).toBe(409);
  expect(unpaid.body).toMatchObject(expectedError);

  stored.status = 'funded';
  stored.funded_at = '2029-12-31T10:00:00Z';
  const before = { ...stored };
  const client = await cancellationQuote(hired.id.toUpperCase(), 'client');
  expect(client.status).toBe(200);
  expect(client.headers.get('cache-control')).toBe('no-store');
  expect(client.body).toEqual({
    quote: {
      band: 'partial', refund_cents: 86250, worker_cents: 25000, platform_cents: 3750,
      currency: 'ZAR', quoted_at: new Date(now).toISOString(),
    },
  });
  expect((await cancellationQuote(hired.id, 'worker')).body).toEqual({
    quote: {
      band: 'worker', refund_cents: 115000, worker_cents: 0, platform_cents: 0,
      currency: 'ZAR', quoted_at: new Date(now).toISOString(),
    },
  });
  expect(stored).toEqual(before);

  for (const [id, token] of [[hired.id, 'other'], [hired.id, 'stranger'], [UNKNOWN, 'client'], ['bad-id', 'client']] as const) {
    const response = await cancellationQuote(id, token);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  }
  expect((await cancellationQuote(hired.id)).status).toBe(401);
  expect((await cancellationQuote(hired.id, 'client', 'POST')).status).toBe(405);

  now = Date.parse(application.startsAt);
  for (const at of [now, now + 1]) {
    now = at;
    const response = await cancellationQuote(hired.id, 'client');
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject(expectedError);
  }
});

test('FR-17 requires bookings.cancel before quoting an assigned party', async () => {
  const bookings = new InMemoryBookingRepository([{ ...application, clientId: 'c3' }], accounts.users);
  const hired = await bookings.hire('c3', FIRST);
  if (typeof hired === 'string') throw new Error(hired);
  const result = await start({ bookings }).cancellationQuote(hired.id, 'unverified');
  expect(result.status).toBe(403);
  expect(result.body.error.code).toBe('id_not_verified');
});

test('both parties can review once and only the author sees a hidden review', async () => {
  const { bookings, hire, review, getBooking } = setup();
  const { body: { booking: { id } } } = await hire();
  const row = bookings.bookings.get(id)!;
  row.booking.status = 'completed';
  row.reviewWindowEndsAt = new Date(Date.now() + 86_400_000).toISOString();

  expect((await review(id, 'client', null)).status).toBe(422);
  expect((await review(id, 'other', 'stranger')).status).toBe(404);
  expect((await review(id, 'client', 'invalid', { stars: 1.5 })).status).toBe(422);
  expect((await review(id, 'client', 'too-long', { stars: 5, comment: 'x'.repeat(501) })).status).toBe(422);

  const input = { stars: 5, comment: 'Good work' };
  const first = await review(id, 'client', 'client-review', input);
  expect(first.status).toBe(201);
  expect(first.body.review).toMatchObject({ ...input, visible: false });
  const replay = await review(id, 'client', 'client-review', input);
  expect(replay.headers.get('idempotency-replayed')).toBe('true');
  expect(replay.body).toEqual(first.body);
  expect((await review(id, 'client', 'client-review', { stars: 1 })).body.error.code).toBe('idempotency_conflict');
  expect((await review(id, 'client', 'client-duplicate')).body.error.code).toBe('already_reviewed');

  expect((await getBooking(id, 'worker')).body.booking.review).toEqual({
    mine: null, theirs: null, window_ends_at: row.reviewWindowEndsAt,
  });
  expect((await getBooking(id, 'client')).body.booking.review?.mine).toEqual(first.body.review);

  const second = await review(id, 'worker', 'worker-review', { stars: 4 });
  expect(second.status).toBe(201);
  expect(second.body.review).toMatchObject({ stars: 4, comment: null, visible: true });
  expect((await getBooking(id, 'worker')).body.booking.review?.theirs).toEqual({ ...first.body.review, visible: true });
  expect((await getBooking(id, 'client')).body.booking.review?.theirs).toEqual(second.body.review);
});

test('review submissions refuse an unverified party', async () => {
  const { bookings, hire, review } = setup({ workerId: 'unverified-worker' });
  const { body: { booking: { id } } } = await hire();
  const row = bookings.bookings.get(id)!;
  row.booking.status = 'completed';
  row.reviewWindowEndsAt = new Date(Date.now() + 86_400_000).toISOString();
  const refused = await review(id, 'trainee', 'unverified');
  expect(refused.status).toBe(403);
  expect(refused.body.error.details).toEqual({ permission: 'reviews.create', level_required: 2 });
});

test('review submissions reject incomplete bookings, closed windows and suspended parties', async () => {
  const { bookings, hire, review } = setup({ workerId: 'suspended' });
  const { body: { booking: { id } } } = await hire();
  expect((await review(id, 'client', 'early')).body.error.code).toBe('not_reviewable');
  const row = bookings.bookings.get(id)!;
  row.booking.status = 'completed';
  row.reviewWindowEndsAt = new Date(Date.now() + 86_400_000).toISOString();
  expect((await review(id, 'suspended', 'suspended')).status).toBe(403);
  row.reviewWindowEndsAt = new Date(Date.now() - 1).toISOString();
  const closed = await review(id, 'client', 'late');
  expect(closed.status).toBe(409);
  expect(closed.body.error.code).toBe('not_reviewable');
});
