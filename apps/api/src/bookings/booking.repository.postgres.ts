import { feeCents, type Booking, type BookingListItem } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import {
  bookingReadAmounts,
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

type ApplicationRow = Omit<HireApplication, 'priceCents'> & { priceCents: string };

type BookingListRow = Pick<Booking, 'id' | 'status' | 'currency'> & {
  client_id: string;
  worker_id: string;
  price_cents: string;
  fee_cents: string;
  title: string | null;
  starts_at: Date;
  first_name: string | null;
};

type BookingRow = BookingListRow & Pick<Booking, 'job_id'> & {
  area: string | null;
  address: string | null;
  expires_at: Date | null;
  funded_at: Date | null;
};

const listColumns = `b.id, b.client_id, b.worker_id, b.status, b.price_cents, b.fee_cents, b.currency,
  j.title, coalesce(j.starts_at, b.original_starts_at) as starts_at, u.first_name`;

// A worker can still see their booking when RLS hides a closed job or the other user's name.
const bookingSource = `from public.bookings b
  left join public.jobs j on j.id = b.job_id
  left join public.users u on u.id = case when b.client_id = $1 then b.worker_id else b.client_id end
  where $1 in (b.client_id, b.worker_id)`;

function toListItem(row: BookingListRow, userId: string): BookingListItem {
  const price = Number(row.price_cents);
  const fee = Number(row.fee_cents);
  return {
    id: row.id,
    ...bookingReadAmounts(row.client_id === userId ? 'client' : 'worker', fee, price + fee),
    status: row.status,
    price_cents: price,
    currency: row.currency,
    job: { title: row.title, starts_at: row.starts_at.toISOString() },
    other_party: { first_name: row.first_name },
  };
}

export class PostgresBookingRepository implements BookingRepository {
  constructor(private readonly db: Db) {}

  async find(userId: string, id: string): Promise<BookingRecord | null> {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [row] } = await tx.query<BookingRow>(
        `select ${listColumns}, b.job_id, b.expires_at, b.funded_at, j.area,
                case when b.status in ('funded','marked_done','completed','disputed') then j.address end as address
           ${bookingSource} and b.id = $2`,
        [userId, id],
      );
      if (!row) return null;
      const item = toListItem(row, userId);
      return {
        clientId: row.client_id,
        workerId: row.worker_id,
        booking: {
          ...item,
          job_id: row.job_id,
          expires_at: row.expires_at?.toISOString() ?? null,
          funded_at: row.funded_at?.toISOString() ?? null,
          job: { ...item.job, area: row.area, address: row.address },
          other_party: {
            ...item.other_party,
            id: item.role === 'client' ? row.worker_id : row.client_id,
          },
        },
      };
    });
  }

  async list(userId: string): Promise<BookingListItem[]> {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<BookingListRow>(
        `select ${listColumns} ${bookingSource} order by starts_at desc, b.id`,
        [userId],
      );
      return rows.map((row) => toListItem(row, userId));
    });
  }

  async hire(clientId: string, applicationId: string): Promise<HireResult> {
    try {
      return await this.db.asUser(clientId, async (tx): Promise<HireResult> => {
        const {
          rows: [application],
        } = await tx.query<ApplicationRow>(
          `select a.id as "applicationId", j.id as "jobId", j.client_id as "clientId", a.worker_id as "workerId",
                  j.status as "jobStatus", a.status as "applicationStatus", j.price_cents as "priceCents",
                  j.currency, j.starts_at::text as "startsAt"
             from public.applications a join public.jobs j on j.id = a.job_id
            where a.id = $1`,
          [applicationId],
        );
        if (!application) return 'not_found';
        if (application.clientId !== clientId) return 'forbidden';
        if (application.jobStatus !== 'open' || application.applicationStatus !== 'pending')
          return 'invalid_state';

        const price = Number(application.priceCents);
        const fee = feeCents(price);
        // Pass the original timestamp through SQL without losing its PostgreSQL microseconds in a JS Date.
        const {
          rows: [booking],
        } = await tx.query<{ id: string }>(
          `insert into public.bookings
             (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           returning id`,
          [
            application.jobId,
            applicationId,
            clientId,
            application.workerId,
            price,
            fee,
            application.currency,
            application.startsAt,
          ],
        );
        return unpaidBooking(booking!.id, application.jobId, price, fee, application.currency);
      });
    } catch (error) {
      // asUser rolls back before a failed insert or concurrent write is turned into an API conflict.
      if (
        error instanceof DbError &&
        (error.code === '23505' || error.code === '42501' || error.code === '40001')
      ) {
        return 'invalid_state';
      }
      throw error;
    }
  }
}
