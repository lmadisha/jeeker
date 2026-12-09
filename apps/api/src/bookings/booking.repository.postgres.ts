import { feeCents, type Booking } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import {
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

type ApplicationRow = Omit<HireApplication, 'priceCents'> & { priceCents: string };

type BookingRow = Pick<Booking, 'id' | 'job_id' | 'status' | 'currency'> & {
  client_id: string;
  worker_id: string;
  price_cents: string;
  fee_cents: string;
  expires_at: Date | null;
  funded_at: Date | null;
};

export class PostgresBookingRepository implements BookingRepository {
  constructor(private readonly db: Db) {}

  async find(userId: string, id: string): Promise<BookingRecord | null> {
    return this.db.asUser(userId, async (tx) => {
      const {
        rows: [row],
      } = await tx.query<BookingRow>(
        `select id, job_id, client_id, worker_id, status, price_cents, fee_cents, currency, expires_at, funded_at
           from public.bookings where id = $1`,
        [id],
      );
      if (!row) return null;
      const price = Number(row.price_cents);
      const fee = Number(row.fee_cents);
      return {
        clientId: row.client_id,
        workerId: row.worker_id,
        booking: {
          id: row.id,
          job_id: row.job_id,
          status: row.status,
          price_cents: price,
          fee_cents: fee,
          total_cents: price + fee,
          currency: row.currency,
          expires_at: row.expires_at?.toISOString() ?? null,
          funded_at: row.funded_at?.toISOString() ?? null,
        },
      };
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
