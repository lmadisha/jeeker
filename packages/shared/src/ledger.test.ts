import { describe, expect, test } from 'vitest';

import { ledgerBalanceCents, type LedgerEntry, type LedgerEntryType } from './index';

function entry(type: LedgerEntryType, amount_cents: number, currency = 'ZAR'): LedgerEntry {
  return {
    id: 'entry',
    booking_id: 'booking',
    type,
    amount_cents,
    currency,
    created_at: '2026-12-09T00:00:00.000Z',
  };
}

describe('ledgerBalanceCents', () => {
  test('returns zero for an empty ledger and subtracts releases, fees and refunds from holds', () => {
    expect(ledgerBalanceCents([])).toBe(0);
    expect(
      ledgerBalanceCents([
        entry('hold', 11500),
        entry('release', 9000),
        entry('fee', 1500),
        entry('refund', 500),
        entry('refund', 250),
      ]),
    ).toBe(250);
  });

  test('refuses mixed currencies', () => {
    expect(() => ledgerBalanceCents([entry('hold', 100), entry('refund', 100, 'USD')])).toThrow();
  });

  test.each([0.5, Number.MAX_SAFE_INTEGER + 1, NaN])('refuses an unsafe amount (%s)', (amount) => {
    expect(() => ledgerBalanceCents([entry('hold', amount)])).toThrow();
  });

  test('computes an exact balance and refuses an unsafe result', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(
      ledgerBalanceCents([
        entry('hold', max),
        entry('hold', 2),
        entry('fee', 1),
        entry('refund', 1),
      ]),
    ).toBe(max);
    expect(() => ledgerBalanceCents([entry('hold', max), entry('hold', 1)])).toThrow();
  });
});
