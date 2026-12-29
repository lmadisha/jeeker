import type { ProviderEvent } from '@jeeker/payments';

import type { SystemDb, Tx } from '../db';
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
  | 'ignored_charge_failed'
  | 'ignored_event_collision';

/** The results that leave the client's money with no booking. */
const unmatchedReasons: Partial<Record<FundingResult, string>> = {
  ignored_unknown_booking: 'unknown_booking',
  ignored_not_payable: 'not_payable',
  ignored_amount_mismatch: 'amount_mismatch',
  conflict: 'duplicate_charge',
};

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

export function isBookingReference(reference: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference);
}

/** A verified charge funds its booking once, or is kept in unmatched_charges to be paid back. */
export async function fundFromPaymentEvent(
  systemDb: SystemDb,
  ledger: LedgerRepository,
  event: ProviderEvent,
  onNotice?: NoticeSink,
): Promise<FundingResult> {
  if (event.type !== 'CHARGE_SUCCEEDED') return 'ignored_charge_failed';

  const notices: Notice[] = [];
  const result = await systemDb.transaction(async (tx): Promise<FundingResult> => {
    // One message per charge at a time: the database policies see only saved rows.
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 218))', [event.id]);
    const charge = [event.id, event.reference, event.amount.cents, event.amount.currency];
    const {
      rows: [hold],
    } = await tx.query<{ same: boolean; status: string }>(
      `select l.booking_id::text = lower($2) and l.amount_cents = $3 and l.currency = $4 as same, b.status
         from public.ledger_entries l join public.bookings b on b.id = l.booking_id
        where l.type = 'hold' and l.provider_event_id = $1`,
      charge,
    );
    if (hold && !hold.same) return 'ignored_event_collision';
    if (hold && hold.status !== 'awaiting_payment') return 'replayed';
    const {
      rows: [kept],
    } = await tx.query<{ same: boolean }>(
      `select reference = $2 and amount_cents = $3 and currency = $4 as same
         from public.unmatched_charges where provider_event_id = $1`,
      charge,
    );
    if (kept) return kept.same ? 'replayed' : 'ignored_event_collision';

    const outcome = await fundBooking(tx, ledger, event, notices);
    const reason = unmatchedReasons[outcome];
    if (reason && !hold) {
      await tx.query(
        `insert into public.unmatched_charges
           (provider_event_id, reference, booking_id, amount_cents, currency, reason)
         values ($1, $2, $3, $4, $5, $6)`,
        [event.id, event.reference, reason === 'unknown_booking' ? null : event.reference,
          event.amount.cents, event.amount.currency, reason],
      );
    }
    return outcome;
  });
  await emitNotices(onNotice, notices);
  return result;
}

async function fundBooking(
  tx: Tx,
  ledger: LedgerRepository,
  event: ProviderEvent,
  notices: Notice[],
): Promise<FundingResult> {
  if (!isBookingReference(event.reference)) return 'ignored_unknown_booking';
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
    if (result === 'written') throw new Error('Funded booking was missing its hold');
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
}
