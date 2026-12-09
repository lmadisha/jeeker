import { randomUUID } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import { InMemoryLedgerRepository } from './ledger.repository.fake';
import { InvalidLedgerEntryError, type NewLedgerEntry } from './ledger.repository';

const hold: NewLedgerEntry = {
  bookingId: randomUUID(),
  type: 'hold',
  amountCents: 11500,
  currency: 'ZAR',
  providerEventId: 'test-hold',
};

describe('InMemoryLedgerRepository', () => {
  test.each<Partial<NewLedgerEntry>>([
    { amountCents: 0 },
    { amountCents: -1 },
    { amountCents: 1.5 },
    { amountCents: Number.MAX_SAFE_INTEGER + 1 },
    { currency: 'zar' },
    { currency: 'ZAR ' },
    { bookingId: 'invalid' },
    { providerEventId: null as unknown as string },
    { providerEventId: '' },
    { providerEventId: ' ' },
    { providerEventId: ' padded ' },
    { type: 'refund', providerEventId: '' },
    { type: 'release', providerEventId: null as unknown as string },
  ])('refuses invalid input %j', async (changes) => {
    const repo = new InMemoryLedgerRepository();
    await expect(repo.append({ ...hold, ...changes })).rejects.toBeInstanceOf(
      InvalidLedgerEntryError,
    );
    expect(await repo.entries(hold.bookingId)).toEqual([]);
  });

  test('writes a hold once and replays an identical provider event', async () => {
    const repo = new InMemoryLedgerRepository();
    expect(await repo.append(hold)).toBe('written');
    expect(await repo.append({ ...hold, bookingId: hold.bookingId.toUpperCase() })).toBe(
      'replayed',
    );
    expect(await repo.entries(hold.bookingId)).toEqual([
      {
        id: expect.any(String),
        booking_id: hold.bookingId,
        type: hold.type,
        amount_cents: hold.amountCents,
        currency: hold.currency,
        created_at: expect.any(String),
      },
    ]);
  });

  test.each<Partial<NewLedgerEntry>>([
    { bookingId: randomUUID() },
    { type: 'refund' },
    { amountCents: 11501 },
    { currency: 'USD' },
  ])('conflicts when the same event changes %j', async (changes) => {
    const repo = new InMemoryLedgerRepository();
    await repo.append(hold);
    expect(await repo.append({ ...hold, ...changes })).toBe('conflict');
    expect(await repo.entries(hold.bookingId)).toHaveLength(1);
  });

  test.each(['hold', 'release', 'fee'] as const)(
    'conflicts on a second %s with a different event',
    async (type) => {
      const repo = new InMemoryLedgerRepository();
      expect(await repo.append({ ...hold, type })).toBe('written');
      expect(await repo.append({ ...hold, type, providerEventId: 'other-event' })).toBe('conflict');
      expect(await repo.entries(hold.bookingId)).toHaveLength(1);
    },
  );

  test('a retried refund is replayed; refunds with different keys are both written, ordered by timestamp and id', async () => {
    const repo = new InMemoryLedgerRepository();
    const refund = { ...hold, type: 'refund', providerEventId: 'refund-1' } as const;
    expect(await repo.append(refund)).toBe('written');
    expect(await repo.append(refund)).toBe('replayed');
    expect(await repo.append({ ...refund, providerEventId: 'refund-2' })).toBe('written');
    const entries = await repo.entries(hold.bookingId);
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => [entry.created_at, entry.id].join(' '))).toEqual(
      entries.map((entry) => [entry.created_at, entry.id].join(' ')).sort(),
    );
  });
});
