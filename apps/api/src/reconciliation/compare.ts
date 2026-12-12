import type { ProviderTransaction } from '@jeeker/payments';
import type { LedgerEntry, ReconciliationDifference } from '@jeeker/shared';

export type Movement = Pick<ProviderTransaction, 'reference' | 'type' | 'amount'>;
export type Difference = Omit<ReconciliationDifference, 'id'>;

const providerTypes = { hold: 'charge', refund: 'refund', release: 'payout', fee: null } as const;

export function ledgerMovements(entries: readonly LedgerEntry[]): Movement[] {
  return entries.flatMap((entry) => {
    const type = providerTypes[entry.type];
    if (!type) return [];
    if (!Number.isSafeInteger(entry.amount_cents) || entry.amount_cents <= 0) {
      throw new Error('Invalid ledger amount');
    }
    return [{
      reference: entry.booking_id,
      type,
      amount: { cents: entry.amount_cents, currency: entry.currency },
    }];
  });
}

function addMovement(
  groups: Map<string, { reference: string; currency: string; ledger: number[]; provider: number[] }>,
  { reference, type, amount }: Movement,
  side: 'ledger' | 'provider',
) {
  const { currency, cents } = amount;
  const key = JSON.stringify([reference, type, currency]);
  let group = groups.get(key);
  if (!group) {
    group = { reference, currency, ledger: [], provider: [] };
    groups.set(key, group);
  }
  group[side].push(cents);
}

export function compareTransactions(ledger: readonly Movement[], provider: readonly Movement[]) {
  for (const { amount } of provider) {
    if (!Number.isSafeInteger(amount.cents) || amount.cents <= 0 || !/^[A-Z]{3}$/.test(amount.currency)) {
      throw new Error('Invalid provider amount');
    }
  }
  const groups = new Map<string, { reference: string; currency: string; ledger: number[]; provider: number[] }>();
  for (const movement of ledger) addMovement(groups, movement, 'ledger');
  for (const movement of provider) addMovement(groups, movement, 'provider');

  let checked = 0;
  const differences: Difference[] = [];
  for (const group of groups.values()) {
    const { reference, currency } = group;
    const remaining = new Map<number, number>();
    for (const cents of group.provider) remaining.set(cents, (remaining.get(cents) ?? 0) + 1);

    const ledgerOnly = group.ledger.filter((cents) => {
      const count = remaining.get(cents) ?? 0;
      if (count === 0) return true;
      remaining.set(cents, count - 1);
      return false;
    }).sort((a, b) => a - b);
    const providerOnly = [...remaining].flatMap(([cents, count]) => Array<number>(count).fill(cents))
      .sort((a, b) => a - b);

    // Remove exact matches first so several refunds on one booking do not create false mismatches.
    const unmatched = Math.max(ledgerOnly.length, providerOnly.length);
    checked += group.ledger.length - ledgerOnly.length + unmatched;
    for (let index = 0; index < unmatched; index++) {
      const ledgerCents = ledgerOnly[index] ?? null;
      const providerCents = providerOnly[index] ?? null;
      const kind = ledgerCents === null ? 'missing_in_ledger'
        : providerCents === null ? 'missing_at_provider' : 'amount_mismatch';
      differences.push({ kind, reference, ledgerCents, providerCents, currency });
    }
  }
  return { checked, differences };
}
