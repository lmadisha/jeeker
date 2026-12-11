import type { ProviderEvent } from '@jeeker/payments';

import type { SystemDb } from '../db';
import type { LedgerRepository } from '../ledger/ledger.repository';
import { insertNotice, safely } from '../notifications/notification.repository.postgres';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';

type FundingResult =
  | 'funded'
  | 'replayed'
  | 'ignored_unknown_booking'
  | 'ignored_not_payable'
  | 'ignored_amount_mismatch'
  | 'conflict'
  | 'ignored_charge_failed';

interface BookingRow {
  id: string;
  status: string;
  price_cents: string;
  fee_cents: string;
  currency: string;
  application_id: string;
  job_id: string;
  client_id: string;
  worker_id: string;
}

const unexpectedHold = new Error('Funded booking was missing its hold');

export function isBookingReference(reference: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference);
}

export async function fundFromPaymentEvent(
  systemDb: SystemDb,
  ledger: LedgerRepository,
  event: ProviderEvent,
  onNotice?: NoticeSink,
): Promise<FundingResult> {
  if (event.type !== 'CHARGE_SUCCEEDED') return 'ignored_charge_failed';
  if (!isBookingReference(event.reference)) return 'ignored_unknown_booking';

  const notices: Notice[] = [];
  try {
    const result = await systemDb.transaction(async (tx): Promise<FundingResult> => {
      const {
        rows: [booking],
      } = await tx.query<BookingRow>(
        `select id, status, price_cents, fee_cents, currency, application_id, job_id, client_id, worker_id
         from public.bookings where id = $1 for update`,
        [event.reference],
      );
      if (!booking) return 'ignored_unknown_booking';
      if (booking.status !== 'awaiting_payment' && booking.status !== 'funded') {
        return 'ignored_not_payable';
      }
      const amountCents = Number(booking.price_cents) + Number(booking.fee_cents);
      if (
        !Number.isSafeInteger(amountCents) ||
        event.amount.cents !== amountCents ||
        event.amount.currency !== booking.currency
      ) {
        return 'ignored_amount_mismatch';
      }
      if (booking.status === 'awaiting_payment') {
        // Lock the job and application too: a client cancel or worker withdrawal may race this payment.
        const {
          rows: [state],
        } = await tx.query<{ job: string; application: string }>(
          `select j.status as job, a.status as application
             from public.jobs j join public.applications a on a.job_id = j.id
            where j.id = $1 and a.id = $2 for update`,
          [booking.job_id, booking.application_id],
        );
        if (state?.job !== 'open' || state.application !== 'pending') return 'ignored_not_payable';
      }

      const result = await ledger.append(
        {
          bookingId: booking.id,
          type: 'hold',
          amountCents,
          currency: booking.currency,
          providerEventId: event.id,
        },
        tx,
      );
      if (result === 'conflict') return result;
      if (booking.status === 'funded') {
        // The database requires an existing hold for funded bookings. Roll back if that invariant fails.
        if (result === 'written') throw unexpectedHold;
        return 'replayed';
      }
      // A replayed hold on an unfunded booking (written outside this flow) still completes the funding.

      await tx.query(
        "update public.bookings set status = 'funded', funded_at = now() where id = $1",
        [booking.id],
      );
      const hired = await tx.query(
        "update public.applications set status = 'hired' where id = $1 and status = 'pending'",
        [booking.application_id],
      );
      const filled = await tx.query(
        "update public.jobs set status = 'filled' where id = $1 and status = 'open'",
        [booking.job_id],
      );
      // Checked under lock above, so a miss here is a broken invariant: roll back and let the provider retry.
      if (hired.rowCount !== 1 || filled.rowCount !== 1)
        throw new Error('Funding transition failed');
      // Same transaction as the funding: a rolled-back payment leaves no notification. Both sides open the booking.
      const job = await safely(tx, async () => (await tx.query<{ title: string }>(
        'select title from public.jobs where id = $1', [booking.job_id],
      )).rows[0], undefined);
      for (const userId of [booking.worker_id, booking.client_id]) {
        const notice: Notice = {
          userId, kind: 'payment', path: `/bookings/${booking.id}`, params: { job_title: job?.title },
        };
        if (await insertNotice(tx, notice)) notices.push(notice);
      }
      return 'funded';
    });
    await emitNotices(onNotice, notices);
    return result;
  } catch (error) {
    if (error === unexpectedHold) return 'conflict';
    throw error;
  }
}
