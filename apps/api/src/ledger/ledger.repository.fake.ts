import { randomUUID } from 'node:crypto';

import type { LedgerEntry } from '@jeeker/shared';

import type { Tx } from '../db';
import {
  validateLedgerEntry,
  type LedgerRepository,
  type NewLedgerEntry,
} from './ledger.repository';

export class InMemoryLedgerRepository implements LedgerRepository {
  private readonly rows: { entry: LedgerEntry; providerEventId: string }[] = [];

  constructor(private readonly now: () => Date = () => new Date()) {}

  async append(input: NewLedgerEntry, tx?: Tx) {
    // The in-memory fake does not run SQL or simulate rollback.
    void tx;
    validateLedgerEntry(input);
    const { bookingId, type, amountCents, currency, providerEventId } = input;
    const booking = bookingId.toLowerCase();
    const existing = this.rows.find((row) => row.providerEventId === providerEventId)?.entry;
    if (existing) {
      const same =
        existing.booking_id === booking &&
        existing.type === type &&
        existing.amount_cents === amountCents &&
        existing.currency === currency;
      return same ? 'replayed' : 'conflict';
    }

    if (
      type !== 'refund' &&
      this.rows.some(({ entry }) => entry.booking_id === booking && entry.type === type)
    ) {
      return 'conflict';
    }

    this.rows.push({
      entry: {
        id: randomUUID(),
        booking_id: booking,
        type,
        amount_cents: amountCents,
        currency,
        created_at: this.now().toISOString(),
      },
      providerEventId,
    });
    return 'written';
  }

  entriesInPeriod(from: string, to: string): LedgerEntry[] {
    return this.rows.flatMap(({ entry }) =>
      entry.created_at >= from && entry.created_at < to ? [{ ...entry }] : [],
    );
  }

  async entries(bookingId: string): Promise<LedgerEntry[]> {
    return this.rows
      .filter(({ entry }) => entry.booking_id === bookingId.toLowerCase())
      .map(({ entry }) => ({ ...entry }))
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  }
}
