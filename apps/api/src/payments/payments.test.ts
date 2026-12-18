import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { FakePaymentProvider } from '@jeeker/payments/testing';
import type { HireApplicationResponse, PaymentReceiptResponse, PaymentsResponse } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryBookingRepository } from '../bookings/booking.repository.fake';
import { createApiServer } from '../server';
import { InMemoryPaymentRepository, type FakePayment } from './payment.repository.fake';

const CHARGE = 'aaaaaaaa-1111-4111-8111-111111111111';
const REFUND = 'bbbbbbbb-2222-4222-8222-222222222222';
const BOOKING = '33333333-3333-4333-8333-333333333333';
const open: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const server of open.splice(0)) server.close();
});

const account = (id: string, types: ('client' | 'worker')[], idVerified = true) => ({
  id, phone: `fixture:${id}`, types, idVerified, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: true,
});

const payment = (over: Partial<FakePayment>): FakePayment => ({
  id: CHARGE, kind: 'charge', bookingId: BOOKING, jobTitle: 'Set out tables', workerFirstName: 'Thandi',
  amountCents: 11500, currency: 'ZAR', createdAt: '2030-01-01T10:00:00.000Z', clientId: 'client', serviceFeeCents: 1500,
  ...over,
});

async function setup(payments?: InMemoryPaymentRepository) {
  const users = new InMemoryUserRepository([
    account('client', ['client']), account('other', ['client']), account('newbie', ['client'], false),
  ]);
  const server = createApiServer({
    users, payments,
    auth: new FakeAuthAdapter({ client: 'client', other: 'other', newbie: 'newbie' }),
  }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  return async (path: string, token?: string, method = 'GET') => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method, headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    return { status: response.status, cache: response.headers.get('cache-control'), json: await response.json() as never };
  };
}

const repo = () => new InMemoryPaymentRepository([
  payment({}),
  payment({ id: REFUND, kind: 'refund', amountCents: 5000, createdAt: '2030-01-02T10:00:00.000Z', serviceFeeCents: undefined }),
]);

test('a client lists their charges and refunds, newest first, without internal fields', async () => {
  const call = await setup(repo());
  const { status, cache, json } = await call('/v1/me/payments', 'client');
  const body = json as PaymentsResponse;
  expect(status).toBe(200);
  expect(cache).toBe('no-store');
  expect(body.payments.map((p) => [p.id, p.kind, p.amountCents])).toEqual([[REFUND, 'refund', 5000], [CHARGE, 'charge', 11500]]);
  expect(body.payments[1]).toEqual({
    id: CHARGE, kind: 'charge', bookingId: BOOKING, jobTitle: 'Set out tables', workerFirstName: 'Thandi',
    amountCents: 11500, currency: 'ZAR', createdAt: '2030-01-01T10:00:00.000Z',
  });
});

test('another client sees an empty list', async () => {
  const call = await setup(repo());
  expect((await call('/v1/me/payments', 'other')).json).toEqual({ payments: [] });
});

test('a client opens the receipt for a charge, with the fee, and a refund receipt has none', async () => {
  const call = await setup(repo());
  const charge = (await call(`/v1/me/payments/${CHARGE}/receipt`, 'client')).json as PaymentReceiptResponse;
  expect(charge.receipt).toEqual({
    receiptNumber: 'JK-AAAAAAAA', kind: 'charge', date: '2030-01-01T10:00:00.000Z', jobTitle: 'Set out tables',
    workerFirstName: 'Thandi', bookingId: BOOKING, amountCents: 11500, currency: 'ZAR', serviceFeeCents: 1500,
  });
  const refund = (await call(`/v1/me/payments/${REFUND}/receipt`, 'client')).json as PaymentReceiptResponse;
  expect(refund.receipt).toMatchObject({ receiptNumber: 'JK-BBBBBBBB', kind: 'refund', amountCents: 5000 });
  expect(refund.receipt).not.toHaveProperty('serviceFeeCents');
});

test("another client gets 404 for someone else's receipt, and so does a bad id", async () => {
  const call = await setup(repo());
  expect((await call(`/v1/me/payments/${CHARGE}/receipt`, 'other')).status).toBe(404);
  expect((await call('/v1/me/payments/not-an-id/receipt', 'client')).status).toBe(404);
});

test('sign-in and permission are checked first', async () => {
  const call = await setup(repo());
  expect((await call('/v1/me/payments')).status).toBe(401);
  const denied = await call('/v1/me/payments', 'newbie');
  expect(denied.status).toBe(403);
  expect(denied.json).toMatchObject({ error: { details: { permission: 'bookings.view' } } });
  expect((await call('/v1/me/payments', 'client', 'POST')).status).toBe(405);
});

test('without a repository the endpoint is unavailable', async () => {
  const call = await setup();
  expect((await call('/v1/me/payments', 'client')).status).toBe(503);
});

test('checkout refuses an awaiting-payment booking after the client changes their address', async () => {
  const client = { ...account('client', ['client']), email: 'first@example.net', emailVerified: true };
  const worker = { ...account('worker', ['worker']), email: 'worker@example.net', emailVerified: true };
  const users = new InMemoryUserRepository([client, worker]);
  const applicationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const bookings = new InMemoryBookingRepository([{
    applicationId,
    jobId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    clientId: client.id,
    workerId: worker.id,
    jobStatus: 'open',
    applicationStatus: 'pending',
    priceCents: 10000,
    currency: 'ZAR',
    startsAt: '2030-01-01T08:00:00.000Z',
  }], users);
  const paymentProvider = new FakePaymentProvider('test-only-secret');
  const checkout = vi.spyOn(paymentProvider, 'createCheckout');
  const server = createApiServer({
    users, bookings, paymentProvider,
    auth: new FakeAuthAdapter({ client: 'client' }),
  }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, key: string) => fetch(`${base}${path}`, {
    method: 'POST', headers: { Authorization: 'Bearer client', 'Idempotency-Key': key },
  });

  const hired = await post(`/v1/applications/${applicationId}/hire`, 'hire');
  expect(hired.status).toBe(201);
  const { booking: { id } } = await hired.json() as HireApplicationResponse;
  client.email = 'changed@example.net';
  client.emailVerified = false;
  const refused = await post(`/v1/bookings/${id}/checkout`, 'checkout');
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: 'email_unverified' } });
  expect(checkout).toHaveBeenCalledTimes(1);
});
