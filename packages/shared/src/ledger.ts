export type LedgerEntryType = 'hold' | 'release' | 'fee' | 'refund';

export interface LedgerEntry {
  id: string;
  booking_id: string;
  type: LedgerEntryType;
  amount_cents: number;
  currency: string;
  created_at: string;
}

/** Holds minus releases, fees and refunds. Pass one booking's entries. A negative result means more went out than was held. */
export function ledgerBalanceCents(entries: readonly LedgerEntry[]): number {
  const currency = entries[0]?.currency;
  let balance = 0n;

  for (const entry of entries) {
    if (entry.currency !== currency) throw new TypeError('Ledger entries must use one currency');
    if (!Number.isSafeInteger(entry.amount_cents))
      throw new RangeError('Ledger amount must be a safe integer');

    const cents = BigInt(entry.amount_cents);
    balance += entry.type === 'hold' ? cents : -cents;
  }

  const cents = Number(balance);
  if (!Number.isSafeInteger(cents)) throw new RangeError('Ledger balance must be a safe integer');
  return cents;
}
