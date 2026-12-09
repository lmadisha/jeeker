import type { LedgerEntry, LedgerEntryType } from '@jeeker/shared';

import type { Tx } from '../db';

export interface NewLedgerEntry {
  bookingId: string;
  type: LedgerEntryType;
  amountCents: number;
  currency: string;
  /**
   * The retry key, stored in provider_event_id. Required for every type: the provider's event or
   * transfer id, or a fixed key the caller derives (never a random one), so a retry is recognised.
   */
  providerEventId: string;
}

export interface LedgerRepository {
  /**
   * A conflict is an alarm. Callers must never treat it as a successful append.
   * A row the database refuses for another reason (wrong currency, unknown booking) throws instead.
   */
  append(entry: NewLedgerEntry, tx?: Tx): Promise<'written' | 'replayed' | 'conflict'>;
  entries(bookingId: string): Promise<LedgerEntry[]>;
}

export class InvalidLedgerEntryError extends Error {
  constructor(readonly field: keyof NewLedgerEntry) {
    super(`Invalid ledger entry field: ${field}`);
    this.name = 'InvalidLedgerEntryError';
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateLedgerEntry(entry: NewLedgerEntry): void {
  if (!uuid.test(entry.bookingId)) throw new InvalidLedgerEntryError('bookingId');
  if (!Number.isSafeInteger(entry.amountCents) || entry.amountCents <= 0) {
    throw new InvalidLedgerEntryError('amountCents');
  }
  if (!/^[A-Z]{3}$/.test(entry.currency)) throw new InvalidLedgerEntryError('currency');
  const key: unknown = entry.providerEventId;
  if (typeof key !== 'string' || key === '' || key !== key.trim()) {
    throw new InvalidLedgerEntryError('providerEventId');
  }
}
