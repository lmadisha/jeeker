import { expect, test } from 'vitest';

import { compareTransactions } from './compare';

test('pairs exact repeats before mismatches and preserves operation type and currency', () => {
  const amount = (cents: number, currency = 'ZAR') => ({ cents, currency });
  const ledger = [
    { reference: 'a', type: 'refund', amount: amount(100) },
    { reference: 'a', type: 'refund', amount: amount(200) },
    { reference: 'a', type: 'refund', amount: amount(100) },
    { reference: 'a', type: 'payout', amount: amount(700) },
    { reference: 'b', type: 'charge', amount: amount(400) },
  ] as const;
  const provider = [
    { reference: 'a', type: 'refund', amount: amount(200) },
    { reference: 'a', type: 'refund', amount: amount(150) },
    { reference: 'a', type: 'refund', amount: amount(100) },
    { reference: 'a', type: 'charge', amount: amount(700) },
    { reference: 'b', type: 'charge', amount: amount(400, 'USD') },
  ] as const;
  const result = compareTransactions(ledger, provider);
  expect(result.checked).toBe(7);
  expect(result.differences).toHaveLength(5);
  expect(result.differences).toEqual(expect.arrayContaining([
    { reference: 'a', kind: 'amount_mismatch', ledgerCents: 100, providerCents: 150, currency: 'ZAR' },
    { reference: 'a', kind: 'missing_at_provider', ledgerCents: 700, providerCents: null, currency: 'ZAR' },
    { reference: 'a', kind: 'missing_in_ledger', ledgerCents: null, providerCents: 700, currency: 'ZAR' },
    { reference: 'b', kind: 'missing_at_provider', ledgerCents: 400, providerCents: null, currency: 'ZAR' },
    { reference: 'b', kind: 'missing_in_ledger', ledgerCents: null, providerCents: 400, currency: 'USD' },
  ]));
});

test('rejects provider amounts that are not positive whole cents or lack a currency code', () => {
  const provider = (cents: number, currency = 'ZAR') =>
    [{ reference: 'a', type: 'charge', amount: { cents, currency } }] as const;
  for (const bad of [provider(0), provider(-5), provider(1.5), provider(Number.MAX_SAFE_INTEGER + 1), provider(100, 'zar')]) {
    expect(() => compareTransactions([], bad)).toThrow('Invalid provider amount');
  }
});
