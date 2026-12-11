import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS, PAYOUT_SWEEP_SECONDS } from '@jeeker/shared';

import type { SystemDb } from '../db';

type RefundRow = {
  booking_id: string;
  amount_cents: string;
  currency: string;
  idempotency_key: string;
  attempts: number;
};

/** Sends the pending rows of booking_refunds to the payment provider. Mirrors PayoutDispatcher. */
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
    try {
      while (await this.sendNext(bookingId)) {
        // Each refund gets its own transaction and row lock.
      }
    } catch {
      console.error('Refund dispatch transaction failed');
    }
  }

  private sendNext(bookingId?: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const { rows: [refund] } = await tx.query<RefundRow>(
        `select booking_id, amount_cents, currency, idempotency_key, attempts from public.booking_refunds
         where status = 'pending' and next_attempt_at <= now()
           ${bookingId === undefined ? '' : 'and booking_id = $1'}
         order by next_attempt_at, created_at, booking_id limit 1 for update skip locked`,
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
          // key if a crash rolls back the transaction after sending, so one booking is refunded once.
          const operation = await this.provider.refund({
            amount: { cents, currency: refund.currency },
            reference: refund.booking_id,
            idempotencyKey: refund.idempotency_key,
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
        `update public.booking_refunds set status = $2, attempts = attempts + 1,
           provider_operation_id = $3, last_error = $4, updated_at = now(),
           next_attempt_at = coalesce(now() + make_interval(secs => $5::integer), next_attempt_at)
         where booking_id = $1`,
        [refund.booking_id, status, operationId, errorCode, retryDelaySeconds],
      );
      return true;
    });
  }

  /** There is no LISTEN: a cancellation dispatches its own refund. This sweep recovers refunds a crash or an outage left pending. */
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
