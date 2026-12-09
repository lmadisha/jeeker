import type { LedgerEntry } from '@jeeker/shared';

import type { SystemDb, Tx } from '../db';
import {
  validateLedgerEntry,
  type LedgerRepository,
  type NewLedgerEntry,
} from './ledger.repository';

type LedgerRow = Omit<LedgerEntry, 'amount_cents' | 'created_at'> & {
  amount_cents: string;
  created_at: Date;
};

export class PostgresLedgerRepository implements LedgerRepository {
  constructor(private readonly db: SystemDb) {}

  async append(entry: NewLedgerEntry, tx?: Tx) {
    validateLedgerEntry(entry);
    const values = [
      entry.bookingId,
      entry.type,
      entry.amountCents,
      entry.currency,
      entry.providerEventId,
    ];
    const write = async (tx: Tx): ReturnType<LedgerRepository['append']> => {
      // Serialize retries before checking the event and running the insert triggers.
      await tx.query('select id from public.bookings where id = $1 for update', [entry.bookingId]);
      // Skip known events and second holds before the insert triggers, so a different
      // charge on a funded booking still reports a conflict to the webhook.
      const inserted = await tx.query(
        `insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
         select $1::uuid, $2::ledger_type, $3::bigint, $4::char(3), $5::text
         where not exists (select 1 from public.ledger_entries where provider_event_id = $5)
           and ($2::ledger_type <> 'hold' or not exists (
             select 1 from public.ledger_entries where booking_id = $1 and type = 'hold'
           ))
         on conflict do nothing returning id`,
        values,
      );
      if (inserted.rowCount === 1) return 'written';

      const matching = await tx.query(
        `select 1 from public.ledger_entries
         where provider_event_id = $5
           and booking_id = $1 and type = $2 and amount_cents = $3 and currency = $4`,
        values,
      );
      return matching.rowCount === 1 ? 'replayed' : 'conflict';
    };
    return tx ? write(tx) : this.db.transaction(write);
  }

  async entries(bookingId: string): Promise<LedgerEntry[]> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<LedgerRow>(
        `select id, booking_id, type, amount_cents, currency, created_at
         from public.ledger_entries where booking_id = $1 order by created_at, id`,
        [bookingId],
      );
      return rows.map((row) => {
        const amount = Number(row.amount_cents);
        if (!Number.isSafeInteger(amount))
          throw new RangeError('Ledger amount must be a safe integer');
        return { ...row, amount_cents: amount, created_at: row.created_at.toISOString() };
      });
    });
  }
}
