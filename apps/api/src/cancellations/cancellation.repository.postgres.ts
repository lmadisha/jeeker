import type { Booking } from '@jeeker/shared';

import type { SystemDb } from '../db';
import type { LedgerRepository } from '../ledger/ledger.repository';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import { insertNotice } from '../notifications/notification.repository.postgres';
import {
  decideCancellation,
  type CancelInput,
  type CancelOutcome,
  type CancellationRepository,
} from './cancellation.repository';

interface BookingRow {
  client_id: string;
  worker_id: string;
  status: Booking['status'];
  price_cents: string;
  fee_cents: string;
  currency: Booking['currency'];
  funded_at: Date | null;
  original_starts_at: Date;
  job_id: string;
  application_id: string;
}

export class PostgresCancellationRepository implements CancellationRepository {
  constructor(
    private readonly systemDb: SystemDb,
    private readonly ledger: LedgerRepository,
    private readonly onNotice?: NoticeSink,
  ) {}

  async cancel({ bookingId, userId, refundCents, now }: CancelInput): Promise<CancelOutcome> {
    const notices: Notice[] = [];
    const outcome = await this.systemDb.transaction(async (tx): Promise<CancelOutcome> => {
      // The booking lock serialises two cancels, a cancel and a release, and a cancel and a webhook.
      const { rows: [booking] } = await tx.query<BookingRow>(
        `select client_id, worker_id, status, price_cents, fee_cents, currency, funded_at,
                original_starts_at, job_id, application_id
           from public.bookings where id = $1 for update`,
        [bookingId],
      );
      if (!booking || ![booking.client_id, booking.worker_id].includes(userId)) return 'not_cancellable';

      const record = {
        clientId: booking.client_id, workerId: booking.worker_id, status: booking.status,
        fundedAt: booking.funded_at?.getTime() ?? null, startsAt: booking.original_starts_at.getTime(),
        priceCents: Number(booking.price_cents), feeCents: Number(booking.fee_cents), currency: booking.currency,
      };
      const decision = decideCancellation(record, userId, now, refundCents);
      if (typeof decision === 'string' || 'quote' in decision) return decision;

      const { settle, by, late } = decision;
      const other = by === 'client' ? booking.worker_id : booking.client_id;
      // The database requires every outflow in the ledger, and together equal to the hold, before
      // the booking becomes refunded. A row the ledger does not write now is a broken invariant: roll back.
      for (const [type, amountCents] of [
        ['refund', settle.refund_cents], ['release', settle.worker_cents], ['fee', settle.platform_cents],
      ] as const) {
        if (amountCents === 0) continue;
        const written = await this.ledger.append(
          { bookingId, type, amountCents, currency: record.currency, providerEventId: `${type}:${bookingId}` }, tx,
        );
        if (written !== 'written') throw new Error('Cancellation ledger conflict');
      }
      await tx.query("update public.bookings set status = 'refunded' where id = $1", [bookingId]);
      // After the booking is refunded: the jobs update policy hides a job that still has a live booking
      // from FOR UPDATE. The job and application are locked after the booking, as funding does.
      const { rows: [job] } = await tx.query<{ title: string; status: string; app_status: string; offering_id: string }>(
        `select j.title, j.status, a.status as app_status, a.offering_id
           from public.jobs j join public.applications a on a.job_id = j.id
          where j.id = $1 and a.id = $2 for update`,
        [booking.job_id, booking.application_id],
      );
      if (job?.status !== 'filled' || job.app_status !== 'hired') {
        throw new Error('Cancellation found a funded booking without a filled job');
      }
      await tx.query(
        `insert into public.booking_refunds (booking_id, amount_cents, currency, idempotency_key, requested_by)
         values ($1, $2, $3, $4, $5)`,
        [bookingId, settle.refund_cents, record.currency, `refund:${bookingId}`, userId],
      );
      if (settle.worker_cents > 0) {
        await tx.query(
          `insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
           values ($1, $2, $3, $4)`,
          [bookingId, settle.worker_cents, record.currency, `payout:${bookingId}`],
        );
      }

      // A worker cancelling reopens the job for the client. A client cancelling ends it.
      const moved = await tx.query('update public.jobs set status = $2 where id = $1 and status = $3', [
        booking.job_id, by === 'worker' ? 'open' : 'cancelled', 'filled',
      ]);
      // A policy filters rather than refuses. Checked under lock, so a miss is a broken invariant: roll back.
      if (moved.rowCount !== 1) throw new Error('Cancellation could not release the job');
      if (by === 'worker') {
        await tx.query("update public.applications set status = 'withdrawn' where id = $1", [booking.application_id]);
        if (late) {
          await tx.query('update public.offerings set cancellations = cancellations + 1 where id = $1', [job.offering_id]);
        }
      }

      // insertNotice runs in a savepoint: a notice that cannot be saved never fails the cancellation.
      const notice: Notice = {
        userId: other, kind: 'cancellation', path: `/bookings/${bookingId}`, params: { job_title: job.title },
      };
      if (await insertNotice(tx, notice)) notices.push(notice);
      return {
        cancellation: {
          refund_cents: settle.refund_cents, worker_cents: settle.worker_cents,
          platform_cents: settle.platform_cents, currency: record.currency, cancelled_by: by,
        },
      };
    });
    await emitNotices(this.onNotice, notices);
    return outcome;
  }
}
