import { expect, test } from 'vitest';

import { cancellationQuote } from './index';

import { cancellationSummary } from './constants';

test('cancellationSummary fills policy placeholders and leaves unknown ones', () => {
  expect(
    cancellationSummary(
      '{graceMinutes}m {fullRefundHours}h {partialRefundPercent}% {lateHours}h {lateRefundPercent}% {other}',
    ),
  ).toBe('10m 24h 75% 2h 50% {other}');
});

const now = Date.parse('2026-12-12T10:00:00Z');
const hour = 3_600_000;
const grace = 10 * 60_000;
const input = {
  by: 'client' as const, now, startsAt: now + 20 * hour, fundedAt: now - hour,
  priceCents: 100000, feeCents: 15000,
};

test.each([
  [24 * hour + 1, 'full', 115000, 0, 0],
  [24 * hour, 'partial', 86250, 25000, 3750],
  [20 * hour, 'partial', 86250, 25000, 3750],
  [2 * hour + 1, 'partial', 86250, 25000, 3750],
  [2 * hour, 'late', 57500, 50000, 7500],
  [2 * hour - 1, 'late', 57500, 50000, 7500],
])('quotes the policy at %i ms before the start', (remaining, band, refund, worker, platform) => {
  expect(cancellationQuote({ ...input, startsAt: now + remaining })).toEqual({
    band, refund_cents: refund, worker_cents: worker, platform_cents: platform,
  });
});

test.each([
  [0, 'grace'],
  [grace - 1, 'grace'],
  [grace, 'grace'],
  [grace + 1, 'late'],
])('applies the grace period at %i ms after funding', (elapsed, band) => {
  const quote = cancellationQuote({ ...input, startsAt: now + hour, fundedAt: now - elapsed });
  expect(quote).toEqual(band === 'grace'
    ? { band, refund_cents: 115000, worker_cents: 0, platform_cents: 0 }
    : { band, refund_cents: 57500, worker_cents: 50000, platform_cents: 7500 });
});

test('a worker gets the worker band even during the grace period', () => {
  expect(cancellationQuote({ ...input, by: 'worker', fundedAt: now })).toEqual({
    band: 'worker', refund_cents: 115000, worker_cents: 0, platform_cents: 0,
  });
});

test.each([
  [20 * hour, 100003, 15001, 25001, 3750],
  [20 * hour, 100002, 15002, 25001, 3751],
  [hour, 100001, 15001, 50001, 7501],
])('rounds worker and platform independently and refunds the exact remainder', (remaining, price, fee, worker, platform) => {
  const quote = cancellationQuote({
    ...input, startsAt: now + remaining, priceCents: price, feeCents: fee,
  });
  expect(quote).toMatchObject({
    refund_cents: price + fee - worker - platform, worker_cents: worker, platform_cents: platform,
  });
});
