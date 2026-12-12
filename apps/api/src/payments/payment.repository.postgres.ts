import { receiptNumber, type PaymentItem, type PaymentReceipt } from '@jeeker/shared';

import type { Db } from '../db';
import type { PaymentRepository } from './payment.repository';

interface Row {
  id: string;
  type: 'hold' | 'refund';
  booking_id: string;
  title: string | null;
  first_name: string | null;
  amount_cents: string;
  fee_cents: string;
  currency: string;
  created_at: Date;
}

// Runs as the signed-in client: the ledger and booking policies already limit the rows to their
// own bookings, and `b.client_id = $1` keeps a worker's side of a booking out.
const select = `select l.id, l.type, l.booking_id, j.title, u.first_name, l.amount_cents,
    b.fee_cents, l.currency, l.created_at
  from public.ledger_entries l
  join public.bookings b on b.id = l.booking_id
  left join public.jobs j on j.id = b.job_id
  left join public.users u on u.id = b.worker_id
  where b.client_id = $1 and l.type in ('hold', 'refund')`;

const kind = (row: Row) => (row.type === 'hold' ? 'charge' : 'refund');
const cents = (value: string) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError('Amount must be a safe integer');
  return n;
};

export class PostgresPaymentRepository implements PaymentRepository {
  constructor(private readonly db: Db) {}

  async list(clientId: string): Promise<PaymentItem[]> {
    const { rows } = await this.db.asUser(clientId, (tx) =>
      tx.query<Row>(`${select} order by l.created_at desc, l.id desc`, [clientId]),
    );
    return rows.map((row) => ({
      id: row.id,
      kind: kind(row),
      bookingId: row.booking_id,
      jobTitle: row.title,
      workerFirstName: row.first_name,
      amountCents: cents(row.amount_cents),
      currency: row.currency,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async receipt(clientId: string, id: string): Promise<PaymentReceipt | null> {
    const { rows } = await this.db.asUser(clientId, (tx) =>
      tx.query<Row>(`${select} and l.id = $2`, [clientId, id]),
    );
    const row = rows[0];
    if (!row) return null;
    return {
      receiptNumber: receiptNumber(row.id),
      kind: kind(row),
      date: row.created_at.toISOString(),
      jobTitle: row.title,
      workerFirstName: row.first_name,
      bookingId: row.booking_id,
      amountCents: cents(row.amount_cents),
      currency: row.currency,
      // The hold is price plus fee, so the fee is part of what the client paid.
      ...(row.type === 'hold' && { serviceFeeCents: cents(row.fee_cents) }),
    };
  }
}
