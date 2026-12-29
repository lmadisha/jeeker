import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS, PAYOUT_SWEEP_SECONDS } from '@jeeker/shared';

import type { SystemDb } from '../db';

/** Where refunds wait, and the key column of each. */
const keys = { booking_refunds: 'booking_id', unmatched_charges: 'id' } as const;
type Table = keyof typeof keys;

type RefundRow = {
  /** booking_refunds only. */
  booking_id: string;
  /** unmatched_charges only, like the two below it. */
  id: string;
  provider_event_id: string;
  reference: string;
  amount_cents: string;
  currency: string;
  idempotency_key: string;
  attempts: number;
};

/**
 * Sends the pending rows of booking_refunds, and of unmatched_charges (payments that funded no booking), to the
 * payment provider. Mirrors PayoutDispatcher.
 */
export class RefundDispatcher {
  constructor(
    private readonly db: SystemDb,
    private readonly provider: PaymentProvider,
    /** Live refunds stay pending until REFUNDS_LIVE=true, like live payouts behind PAYOUTS_LIVE. */
    private readonly options: { mode: 'test' | 'live'; liveEnabled?: boolean } = { mode: 'test' },
  ) {}

  private loggedLiveGate = false;

  async dispatch(bookingId?: string): Promise<void> {
    if (this.options.mode === 'live' && !this.options.liveEnabled) {
      if (!this.loggedLiveGate) {
        this.loggedLiveGate = true;
        console.info('Refunds left pending', 'live_refunds_disabled');
      }
      return;
    }
    // The refund of one booking does not wait for late payments: those go out with the sweep.
    const tables: Table[] = bookingId === undefined ? ['booking_refunds', 'unmatched_charges'] : ['booking_refunds'];
    for (const table of tables) {
      try {
        while (await this.sendNext(table, bookingId)) {
          // Each refund gets its own transaction and row lock.
        }
      } catch {
        console.error('Refund dispatch transaction failed');
      }
    }
  }

  private sendNext(table: Table, bookingId?: string): Promise<boolean> {
    const key = keys[table];
    const columns = table === 'booking_refunds' ? key : `${key}, provider_event_id, reference`;
    return this.db.transaction(async (tx) => {
      const { rows: [refund] } = await tx.query<RefundRow>(
        `select ${columns}, amount_cents, currency, idempotency_key, attempts from public.${table}
         where status = 'pending' and next_attempt_at <= now()
           ${bookingId === undefined ? '' : 'and booking_id = $1'}
         order by next_attempt_at, created_at, ${key} limit 1 for update skip locked`,
        bookingId === undefined ? [] : [bookingId],
      );
      if (!refund) return false;

      const cents = Number(refund.amount_cents);
      let operationId: string | null = null;
      let errorCode: string | null = null;
      if (!Number.isSafeInteger(cents) || cents <= 0) {
        errorCode = 'invalid_refund_amount';
      } else {
        try {
          // Keep the row locked through the call. The provider must honour the same idempotency
          // key if a crash rolls back the transaction after sending, so one row is refunded once.
          const amount = { cents, currency: refund.currency };
          const idempotencyKey = refund.idempotency_key;
          const operation = table === 'booking_refunds'
            ? await this.provider.refund({ amount, reference: refund.booking_id, idempotencyKey })
            : await this.provider.refundCharge({
              chargeId: refund.provider_event_id, amount, reference: refund.reference, idempotencyKey,
            });
          operationId = operation.id;
        } catch {
          errorCode = 'refund_provider_error';
        }
      }

      const retry = errorCode === 'refund_provider_error' && refund.attempts + 1 < PAYOUT_MAX_ATTEMPTS;
      const retryDelaySeconds = retry ? Math.min(60 * 2 ** refund.attempts, 3600) : null;
      const status = retry ? 'pending' : errorCode ? 'failed' : 'sent';
      await tx.query(
        `update public.${table} set status = $2, attempts = attempts + 1,
           provider_operation_id = $3, last_error = $4, updated_at = now(),
           next_attempt_at = coalesce(now() + make_interval(secs => $5::integer), next_attempt_at)
         where ${key} = $1`,
        [refund[key], status, operationId, errorCode, retryDelaySeconds],
      );
      return true;
    });
  }

  /**
   * There is no LISTEN: a cancellation dispatches its own refund. This sweep recovers refunds a crash or an outage left
   * pending, and it is what sends late payments back.
   */
  start(): () => void {
    let sweeping = false;
    const sweep = async () => {
      if (sweeping) return;
      sweeping = true;
      try {
        await this.dispatch();
      } finally {
        sweeping = false;
      }
    };
    const timer = setInterval(() => void sweep(), PAYOUT_SWEEP_SECONDS * 1000);
    timer.unref();
    void sweep();
    return () => clearInterval(timer);
  }
}
