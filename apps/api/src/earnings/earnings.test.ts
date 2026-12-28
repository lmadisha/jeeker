import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { EarningsResponse } from '@jeeker/shared';
import { afterEach, expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { createApiServer } from '../server';
import { toEarnings } from './earnings';
import type { EarningsSource } from './earnings.repository';
import { InMemoryEarningsRepository, type FakeEarningsBooking } from './earnings.repository.fake';

const open: ReturnType<typeof createApiServer>[] = [];
afterEach(() => {
  for (const server of open.splice(0)) server.close();
});

const person = (id: string, types: ('client' | 'worker')[], idVerified = true) => ({
  id, firstName: id, types, idVerified, suspended: false, detailsComplete: true, hasPayoutAccount: false, adminLevel: null,
});

const booking = (id: string, entries: FakeEarningsBooking['entries'], extra: Partial<FakeEarningsBooking> = {}): FakeEarningsBooking => ({
  workerId: 'worker', bookingId: id, jobTitle: `Job ${id}`, clientFirstName: 'Sam', bookingStatus: 'funded',
  bookingFeeCents: 100, updatedAt: '2026-12-01T10:00:00.000Z', entries, ...extra,
});

async function get(rows: FakeEarningsBooking[], token: string | null, earnings: InMemoryEarningsRepository | undefined = new InMemoryEarningsRepository(rows), none = false) {
  const users = new InMemoryUserRepository([
    person('worker', ['worker']), person('rookie', ['worker'], false), person('client', ['client']),
  ]);
  const server = createApiServer({
    users, earnings: none ? undefined : earnings, auth: new FakeAuthAdapter({ worker: 'worker', rookie: 'rookie', client: 'client' }),
  }).listen(0, '127.0.0.1');
  open.push(server);
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/me/earnings`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, cache: response.headers.get('cache-control'), json: await response.json() as EarningsResponse & { error?: { code: string } } };
}

test('totals equal the ledger sums, per booking and overall, newest first', async () => {
  const { status, cache, json } = await get([
    // Funded: 1000 price + 100 fee held. The worker's held share is the price only.
    booking('held', [{ type: 'hold', amountCents: 1100 }]),
    // Completed: released 2000 to the worker, fee 200 taken.
    booking('paid', [
      { type: 'hold', amountCents: 2200 }, { type: 'release', amountCents: 2000 }, { type: 'fee', amountCents: 200 },
    ], { bookingStatus: 'completed', bookingFeeCents: 200, updatedAt: '2026-12-03T10:00:00.000Z', payoutStatus: 'sent' }),
    // Refunded in full.
    booking('refunded', [{ type: 'hold', amountCents: 550 }, { type: 'refund', amountCents: 550 }],
      { bookingStatus: 'refunded', updatedAt: '2026-12-02T10:00:00.000Z' }),
    // Split by a dispute: 300 refunded, 600 released, 100 fee.
    booking('split', [
      { type: 'hold', amountCents: 1000 }, { type: 'refund', amountCents: 300 },
      { type: 'release', amountCents: 600 }, { type: 'fee', amountCents: 100 },
    ], { bookingStatus: 'refunded', updatedAt: '2026-12-04T10:00:00.000Z' }),
    // Someone else's booking never shows.
    booking('other', [{ type: 'hold', amountCents: 9999 }], { workerId: 'someone' }),
    // No ledger rows yet: not an earning.
    booking('unpaid', [], { bookingStatus: 'awaiting_payment' }),
  ], 'worker');
  expect(status).toBe(200);
  expect(cache).toBe('no-store');
  expect(json).toMatchObject({ currency: 'ZAR', paid_cents: 2000, on_its_way_cents: 600, held_cents: 1000 });
  expect(json.bookings.map((row) => [row.booking_id, row.status, row.paid_cents, row.on_its_way_cents, row.held_cents])).toEqual([
    // No payout known for the split, so it is never claimed as sent.
    ['split', 'on_its_way', 0, 600, 0],
    ['paid', 'paid', 2000, 0, 0],
    ['refunded', 'refunded', 0, 0, 0],
    ['held', 'held', 0, 0, 1000],
  ]);
  expect(json.bookings[3]).toMatchObject({ job_title: 'Job held', client_first_name: 'Sam' });
});

test('a disputed booking keeps its hold as held and shows disputed', () => {
  const result = toEarnings([{
    bookingId: 'b', jobTitle: null, clientFirstName: null, bookingStatus: 'disputed', bookingFeeCents: 100,
    currency: 'ZAR', sums: { hold: 1100, release: 0, fee: 0, refund: 0 }, updatedAt: '2026-12-01T00:00:00.000Z', payoutStatus: null,
  }]);
  expect(result).toMatchObject({ paid_cents: 0, held_cents: 1000, bookings: [{ status: 'disputed', job_title: null }] });
});

const source = (id: string, sums: Partial<EarningsSource['sums']>, extra: Partial<EarningsSource> = {}): EarningsSource => ({
  bookingId: id, jobTitle: null, clientFirstName: null, bookingStatus: 'funded', bookingFeeCents: 100, currency: 'ZAR',
  sums: { hold: 0, release: 0, fee: 0, refund: 0, ...sums }, updatedAt: '2026-12-01T00:00:00.000Z', payoutStatus: null, ...extra,
});

test('the status and amounts follow the release and the payout, and the totals are the sums of the rows', () => {
  const completed = { bookingStatus: 'completed' } as const;
  const refunded = { bookingStatus: 'refunded' } as const;
  const result = toEarnings([
    source('sent', { hold: 1210, release: 1100, fee: 110 }, { ...completed, payoutStatus: 'sent' }),
    source('pending', { hold: 1320, release: 1200, fee: 120 }, { ...completed, payoutStatus: 'pending' }),
    source('failed', { hold: 1430, release: 1300, fee: 130 }, { ...completed, payoutStatus: 'failed' }),
    source('unknown', { hold: 1540, release: 1400, fee: 140 }, completed),
    source('late-sent', { hold: 1100, release: 150, fee: 100, refund: 850 }, { ...refunded, payoutStatus: 'sent' }),
    source('late-failed', { hold: 1100, release: 160, fee: 100, refund: 840 }, { ...refunded, payoutStatus: 'failed' }),
    source('full', { hold: 1100, refund: 1100 }, refunded),
    source('full-cancelled', { hold: 1100, refund: 1100 }, { bookingStatus: 'cancelled' }),
    source('disputed', { hold: 1100 }, { bookingStatus: 'disputed' }),
    source('held', { hold: 1900 }),
  ]);
  expect(Object.fromEntries(result.bookings.map((row) => [row.booking_id, [row.status, row.paid_cents, row.on_its_way_cents, row.held_cents]]))).toEqual({
    sent: ['paid', 1100, 0, 0],
    pending: ['on_its_way', 0, 1200, 0],
    failed: ['payout_failed', 0, 1300, 0],
    unknown: ['on_its_way', 0, 1400, 0],
    'late-sent': ['paid', 150, 0, 0],
    'late-failed': ['payout_failed', 0, 160, 0],
    full: ['refunded', 0, 0, 0],
    'full-cancelled': ['refunded', 0, 0, 0],
    disputed: ['disputed', 0, 0, 1000],
    held: ['held', 0, 0, 1800],
  });
  expect(result).toMatchObject({ paid_cents: 1250, on_its_way_cents: 4060, held_cents: 2800 });
});

test('another currency is left out of the totals and logged without booking details', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const result = toEarnings([source('usd', { hold: 100 }, { currency: 'USD' }), source('zar', { hold: 1100 })]);
  expect(result).toMatchObject({ paid_cents: 0, held_cents: 1000, bookings: [{ booking_id: 'zar' }] });
  expect(warn).toHaveBeenCalledExactlyOnceWith('Earnings skipped a booking in an unsupported currency');
  warn.mockRestore();
});

test('a refund row without a fee row never makes held negative or counts the client fee', () => {
  const held = (sums: Partial<EarningsSource['sums']>) => toEarnings([source('b', { hold: 1100, ...sums })]).held_cents;
  expect(held({ refund: 200 })).toBe(800);
  expect(held({ refund: 1050 })).toBe(0);
  expect(held({ refund: 1100 })).toBe(0);
  expect(held({ release: 1000, refund: 100 })).toBe(0);
});

test('no earnings gives zero totals and an empty list', async () => {
  expect((await get([], 'worker')).json).toEqual({ currency: 'ZAR', paid_cents: 0, on_its_way_cents: 0, held_cents: 0, bookings: [] });
});

test('needs a session, and a worker who is not verified yet is refused', async () => {
  expect((await get([], null)).status).toBe(401);
  const rookie = await get([], 'rookie');
  expect(rookie.status).toBe(403);
  expect(rookie.json.error?.code).toBeTruthy();
});

test('is unavailable without a repository', async () => {
  const response = await get([], 'worker', undefined, true);
  expect(response.status).toBe(503);
});
