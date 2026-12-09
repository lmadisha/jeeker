import { feeCents } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import {
  unpaidBooking,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

type ApplicationRow = Omit<HireApplication, 'priceCents'> & { priceCents: string };

export class PostgresBookingRepository implements BookingRepository {
  constructor(private readonly db: Db) {}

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
        return unpaidBooking(booking!.id, price, fee, application.currency);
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
