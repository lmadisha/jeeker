import type { Booking, BookingStatus } from '@jeeker/shared';

import type { Db } from '../db';
import type { EarningsRepository, EarningsSource } from './earnings.repository';

interface Row {
  booking_id: string;
  status: BookingStatus;
  fee_cents: string;
  currency: string;
  title: string | null;
  first_name: string | null;
  hold: string;
  release: string;
  fee: string;
  refund: string;
  payout_status: NonNullable<Booking['payout_status']> | null;
  updated_at: Date;
}

function cents(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError('Earnings amount must be a safe integer');
  return n;
}

export class PostgresEarningsRepository implements EarningsRepository {
  constructor(private readonly db: Db) {}

  // Read as the worker: the ledger policy lets a booking's worker read that booking's rows and no others.
  // A closed job or the client's name can be hidden by RLS, so both are left joins.
  forWorker(workerId: string): Promise<EarningsSource[]> {
    return this.db.asUser(workerId, async (tx) => {
      const { rows } = await tx.query<Row>(
        `select b.id as booking_id, b.status, b.fee_cents, b.currency, j.title, u.first_name,
                coalesce(sum(l.amount_cents) filter (where l.type = 'hold'), 0) as hold,
                coalesce(sum(l.amount_cents) filter (where l.type = 'release'), 0) as release,
                coalesce(sum(l.amount_cents) filter (where l.type = 'fee'), 0) as fee,
                coalesce(sum(l.amount_cents) filter (where l.type = 'refund'), 0) as refund,
                max(l.created_at) as updated_at,
                case when count(*) filter (where l.type = 'release') > 0 then public.booking_payout_status(b.id) end as payout_status
           from public.bookings b
           join public.ledger_entries l on l.booking_id = b.id
           left join public.jobs j on j.id = b.job_id
           left join public.users u on u.id = b.client_id
          where b.worker_id = $1
          group by b.id, j.title, u.first_name`,
        [workerId],
      );
      return rows.map((row) => ({
        bookingId: row.booking_id,
        jobTitle: row.title,
        clientFirstName: row.first_name,
        bookingStatus: row.status,
        bookingFeeCents: cents(row.fee_cents),
        currency: row.currency,
        sums: { hold: cents(row.hold), release: cents(row.release), fee: cents(row.fee), refund: cents(row.refund) },
        payoutStatus: row.payout_status,
        updatedAt: row.updated_at.toISOString(),
      }));
    });
  }
}
