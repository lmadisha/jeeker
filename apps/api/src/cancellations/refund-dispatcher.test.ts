import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS } from '@jeeker/shared';
import { expect, test, vi } from 'vitest';

import type { SystemDb, Tx } from '../db';
import { RefundDispatcher } from './refund-dispatcher';

const BOOKING = '11111111-1111-4111-8111-111111111111';

/** A system database with one pending refund row. `updates` records what the dispatcher wrote back. */
function database(row: Partial<{ amount_cents: string; attempts: number }> = {}) {
  const updates: unknown[][] = [];
  let pending = true;
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('select booking_id')) {
      const rows = pending
        ? [{ booking_id: BOOKING, amount_cents: '8625', currency: 'ZAR', idempotency_key: `refund:${BOOKING}`, attempts: 0, ...row }]
        : [];
      pending = false;
      return { rows };
    }
    updates.push(params);
    return { rows: [] };
  });
  const db: SystemDb = { transaction: (fn) => fn({ query } as unknown as Tx) };
  return { db, updates, query };
}

const provider = (refund: PaymentProvider['refund']) => ({ refund }) as PaymentProvider;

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
  await expect(new RefundDispatcher(db, provider(vi.fn())).dispatch()).resolves.toBeUndefined();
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
