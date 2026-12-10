import type { ProviderEvent } from '@jeeker/payments';

import type { SystemDb, Tx } from '../db';
import type { LedgerRepository } from '../ledger/ledger.repository';

const refundReasons = {
  ignored_unknown_booking: 'unknown_booking',
  ignored_not_payable: 'not_payable',
  ignored_amount_mismatch: 'amount_mismatch',
  conflict: 'duplicate_charge',
} as const;

type UnmatchedOutcome = keyof typeof refundReasons;
type FundingResult =
  | UnmatchedOutcome
  | 'funded'
  | 'replayed'
  | 'ignored_charge_failed'
  | 'ignored_unrecordable_amount'
  | 'ignored_event_collision';

async function recordUnmatched(
  tx: Tx,
  event: ProviderEvent,
  outcome: UnmatchedOutcome,
  bookingId?: string,
): Promise<UnmatchedOutcome | 'ignored_unrecordable_amount'> {
  // Store what can be refunded. A malformed amount cannot be refunded, so alarm instead of failing every retry.
  const currency = event.amount.currency.toUpperCase();
  if (!Number.isSafeInteger(event.amount.cents) || event.amount.cents <= 0 || !/^[A-Z]{3}$/.test(currency)) {
    return 'ignored_unrecordable_amount';
  }
  await tx.query(
    `insert into public.unmatched_charges
       (provider_event_id, reference, booking_id, amount_cents, currency, reason, idempotency_key)
     values ($1, $2, $3, $4, $5, $6, 'refund-unmatched:' || $1)
     on conflict (provider_event_id) do nothing`,
    [event.id, event.reference, bookingId ?? null, event.amount.cents, currency, refundReasons[outcome]],
  );
  return outcome;
}

interface BookingRow {
  id: string;
  status: string;
  price_cents: string;
  fee_cents: string;
  currency: string;
  application_id: string;
  job_id: string;
}

export function isBookingReference(reference: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference);
}

export async function fundFromPaymentEvent(
  systemDb: SystemDb,
  ledger: LedgerRepository,
  event: ProviderEvent,
): Promise<FundingResult> {
  if (event.type !== 'CHARGE_SUCCEEDED') return 'ignored_charge_failed';

  return systemDb.transaction(async (tx): Promise<FundingResult> => {
    // A retry must keep its original disposition even if the booking's state changed.
    // Serialize the decision for this event across both the ledger and refund outbox.
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [event.id]);
    const queued = await tx.query(
      'select 1 from public.unmatched_charges where provider_event_id = $1',
      [event.id],
    );
    if (queued.rowCount) return 'replayed';
    if (!isBookingReference(event.reference)) return recordUnmatched(tx, event, 'ignored_unknown_booking');

    const {
      rows: [booking],
    } = await tx.query<BookingRow>(
      `select id, status, price_cents, fee_cents, currency, application_id, job_id
       from public.bookings where id = $1 for update`,
      [event.reference],
    );
    if (!booking) return recordUnmatched(tx, event, 'ignored_unknown_booking');
    if (booking.status !== 'awaiting_payment') {
      const hold = await tx.query(
        `select 1 from public.ledger_entries
         where provider_event_id = $1 and booking_id = $2 and type = 'hold'
           and amount_cents = $3 and currency = $4`,
        [event.id, booking.id, event.amount.cents, event.amount.currency],
      );
      if (hold.rowCount) return 'replayed';
      if (booking.status !== 'funded') return recordUnmatched(tx, event, 'ignored_not_payable', booking.id);
    }

    const amountCents = Number(booking.price_cents) + Number(booking.fee_cents);
    if (
      !Number.isSafeInteger(amountCents) ||
      event.amount.cents !== amountCents ||
      event.amount.currency !== booking.currency
    ) {
      return recordUnmatched(tx, event, 'ignored_amount_mismatch', booking.id);
    }
    if (booking.status === 'funded') return recordUnmatched(tx, event, 'conflict', booking.id);

    // Lock the job and application too: a client cancel or worker withdrawal may race this payment.
    const {
      rows: [state],
    } = await tx.query<{ job: string; application: string }>(
      `select j.status as job, a.status as application
         from public.jobs j join public.applications a on a.job_id = j.id
        where j.id = $1 and a.id = $2 for update`,
      [booking.job_id, booking.application_id],
    );
    if (state?.job !== 'open' || state.application !== 'pending') {
      return recordUnmatched(tx, event, 'ignored_not_payable', booking.id);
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
    if (result === 'conflict') {
      // This event already holds money on another ledger row. Refunding it by charge id would take back
      // money the ledger still holds, so alarm for a person instead of refunding (#218 review).
      const collision = await tx.query('select 1 from public.ledger_entries where provider_event_id = $1', [event.id]);
      if (collision.rowCount) return 'ignored_event_collision';
      return recordUnmatched(tx, event, result, booking.id);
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
    return 'funded';
  });
}
