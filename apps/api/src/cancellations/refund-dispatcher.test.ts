import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS } from '@jeeker/shared';
import { expect, test, vi } from 'vitest';

import type { SystemDb, Tx } from '../db';
import { RefundDispatcher } from './refund-dispatcher';

const BOOKING = '11111111-1111-4111-8111-111111111111';

const CHARGE = '22222222-2222-4222-8222-222222222222';

type Row = Partial<{ amount_cents: string; attempts: number }>;

/**
 * A system database with one pending row, a booking refund or a late payment. `updates` records what the dispatcher
 * wrote back.
 */
function database(row: Row = {}, table: 'booking_refunds' | 'unmatched_charges' = 'booking_refunds') {
  const updates: unknown[][] = [];
  let pending = true;
  const stored = {
    booking_refunds: { booking_id: BOOKING, idempotency_key: `refund:${BOOKING}` },
    unmatched_charges: {
      id: CHARGE, provider_event_id: 'late-1', reference: BOOKING, idempotency_key: 'refund-unmatched:late-1',
    },
  }[table];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('select booking_id') || sql.includes('select id')) {
      if (!pending || !sql.includes(`public.${table}`)) return { rows: [] };
      pending = false;
      return { rows: [{ ...stored, amount_cents: '8625', currency: 'ZAR', attempts: 0, ...row }] };
    }
    updates.push(params);
    return { rows: [] };
  });
  const db: SystemDb = { transaction: (fn) => fn({ query } as unknown as Tx) };
  return { db, updates, query };
}

const provider = (refund: PaymentProvider['refund'], refundCharge?: PaymentProvider['refundCharge']) =>
  ({ refund, refundCharge }) as PaymentProvider;

test('sends a late payment through refundCharge and records the result by id', async () => {
  const { db, updates } = database({}, 'unmatched_charges');
  const refund = vi.fn();
  const refundCharge = vi.fn(async () => ({ id: 'refund-9' }));
  await new RefundDispatcher(db, provider(refund, refundCharge)).dispatch();
  expect(refundCharge).toHaveBeenCalledExactlyOnceWith({
    chargeId: 'late-1', amount: { cents: 8625, currency: 'ZAR' }, reference: BOOKING,
    idempotencyKey: 'refund-unmatched:late-1',
  });
  expect(refund).not.toHaveBeenCalled();
  expect(updates).toEqual([[CHARGE, 'sent', 'refund-9', null, null]]);
});

test('the refund of one booking never reads the late payments', async () => {
  const { db, query } = database({}, 'unmatched_charges');
  const refundCharge = vi.fn();
  await new RefundDispatcher(db, provider(vi.fn(), refundCharge)).dispatch(BOOKING);
  expect(query).toHaveBeenCalled();
  expect(query.mock.calls.filter(([sql]) => sql.includes('unmatched_charges'))).toEqual([]);
  expect(refundCharge).not.toHaveBeenCalled();
});

test('a late payment waits, fails, checks its amount and obeys the live gate like a booking refund', async () => {
  const down = vi.fn(async () => { throw new Error('provider down'); });
  const run = async (row: Row, options?: ConstructorParameters<typeof RefundDispatcher>[2]) => {
    const late = database(row, 'unmatched_charges');
    await new RefundDispatcher(late.db, provider(vi.fn(), down), options).dispatch();
    return late.updates;
  };
  expect(await run({})).toEqual([[CHARGE, 'pending', null, 'refund_provider_error', 60]]);
  expect(await run({ attempts: PAYOUT_MAX_ATTEMPTS - 1 }))
    .toEqual([[CHARGE, 'failed', null, 'refund_provider_error', null]]);
  down.mockClear();
  expect(await run({ amount_cents: '0' })).toEqual([[CHARGE, 'failed', null, 'invalid_refund_amount', null]]);
  expect(await run({}, { mode: 'live' })).toEqual([]);
  expect(down).not.toHaveBeenCalled();
});

test('late payments still go out when the booking refunds cannot be read', async () => {
  const { db, updates, query } = database({}, 'unmatched_charges');
  const answer = query.getMockImplementation()!;
  query.mockImplementation(async (sql, params) => {
    if (sql.includes('booking_refunds')) throw new Error('booking_refunds is away');
    return answer(sql, params);
  });
  const alarm = vi.spyOn(console, 'error').mockImplementation(() => {});
  await new RefundDispatcher(db, provider(vi.fn(), async () => ({ id: 'refund-9' }))).dispatch();
  alarm.mockRestore();
  expect(updates).toEqual([[CHARGE, 'sent', 'refund-9', null, null]]);
});

test('sends the stored amount and key, then records the provider operation', async () => {
  const { db, updates } = database();
  const refund = vi.fn(async () => ({ id: 'refund-1' }));
  await new RefundDispatcher(db, provider(refund)).dispatch(BOOKING);
  expect(refund).toHaveBeenCalledExactlyOnceWith({
    amount: { cents: 8625, currency: 'ZAR' }, reference: BOOKING, idempotencyKey: `refund:${BOOKING}`,
  });
  expect(updates).toEqual([[BOOKING, 'sent', 'refund-1', null, null]]);
});

test('a provider failure stays pending with a backoff, then fails at the attempt limit', async () => {
  const refund = vi.fn(async () => { throw new Error('provider down'); });
  const first = database({ attempts: 0 });
  await new RefundDispatcher(first.db, provider(refund)).dispatch();
  expect(first.updates).toEqual([[BOOKING, 'pending', null, 'refund_provider_error', 60]]);

  const last = database({ attempts: PAYOUT_MAX_ATTEMPTS - 1 });
  await new RefundDispatcher(last.db, provider(refund)).dispatch();
  expect(last.updates).toEqual([[BOOKING, 'failed', null, 'refund_provider_error', null]]);
});

test('an invalid stored amount is never sent to the provider', async () => {
  const { db, updates } = database({ amount_cents: '0' });
  const refund = vi.fn();
  await new RefundDispatcher(db, provider(refund)).dispatch();
  expect(refund).not.toHaveBeenCalled();
  expect(updates).toEqual([[BOOKING, 'failed', null, 'invalid_refund_amount', null]]);
});

test('a database failure is logged without leaking and does not throw', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const db: SystemDb = { transaction: async () => { throw new Error('connection to 10.0.0.1 refused'); } };
  await expect(new RefundDispatcher(db, provider(vi.fn())).dispatch(BOOKING)).resolves.toBeUndefined();
  expect(error).toHaveBeenCalledExactlyOnceWith('Refund dispatch transaction failed');
  error.mockRestore();
});

test('leaves live refunds pending until REFUNDS_LIVE turns them on', async () => {
  const { db, updates, query } = database();
  const refund = vi.fn(async () => ({ id: 'refund-1' }));
  await new RefundDispatcher(db, provider(refund), { mode: 'live' }).dispatch(BOOKING);
  expect(refund).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
  expect(updates).toEqual([]);
  await new RefundDispatcher(db, provider(refund), { mode: 'live', liveEnabled: true }).dispatch(BOOKING);
  expect(refund).toHaveBeenCalledOnce();
});
