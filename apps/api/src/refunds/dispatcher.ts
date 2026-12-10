import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS, PAYOUT_SWEEP_SECONDS } from '@jeeker/shared';

import type { SystemDb } from '../db';
import { paymentRetryDelaySeconds } from '../payments/retry';

type RefundRow = {
  provider_event_id: string;
  reference: string;
  amount_cents: string;
  currency: string;
  idempotency_key: string;
  attempts: number;
};

export class RefundDispatcher {
  constructor(
    private readonly db: SystemDb,
    private readonly provider: PaymentProvider,
    private readonly options: { mode: 'test' | 'live'; liveEnabled?: boolean; timeoutMs?: number },
  ) {}

  async dispatch(eventId?: string): Promise<void> {
    if (this.options.mode === 'live' && !this.options.liveEnabled) return;
    try {
      while (await this.refundNext(eventId)) {
        // Each charge gets its own transaction and row lock.
      }
    } catch {
      console.error('Refund dispatch transaction failed');
    }
  }

  private async refundNext(eventId?: string): Promise<boolean> {
    const result = await this.db.transaction(async (tx) => {
      const { rows: [charge] } = await tx.query<RefundRow>(
        `select provider_event_id, reference, amount_cents, currency, idempotency_key, attempts
         from public.unmatched_charges where status = 'pending' and next_attempt_at <= now()
           ${eventId === undefined ? '' : 'and provider_event_id = $1'}
         order by next_attempt_at, created_at, provider_event_id limit 1 for update skip locked`,
        eventId === undefined ? [] : [eventId],
      );
      if (!charge) return null;

      const cents = Number(charge.amount_cents);
      let operationId: string | null = null;
      let errorCode: string | null = null;
      if (!Number.isSafeInteger(cents) || cents <= 0) {
        errorCode = 'invalid_refund_amount';
      } else {
        try {
          // If the provider succeeds but the commit fails, retry with the same key.
          // A hung provider call must not hold the row lock and a pooled connection forever.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const operation = await Promise.race([
            this.provider.refund({
              reference: charge.reference,
              chargeId: charge.provider_event_id,
              amount: { cents, currency: charge.currency },
              idempotencyKey: charge.idempotency_key,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error('Refund timed out')), this.options.timeoutMs ?? 30_000);
            }),
          ]).finally(() => clearTimeout(timer));
          operationId = operation.id;
        } catch {
          errorCode = 'refund_provider_error';
        }
      }

      const retry = errorCode === 'refund_provider_error' && charge.attempts + 1 < PAYOUT_MAX_ATTEMPTS;
      const retryDelay = retry ? paymentRetryDelaySeconds(charge.attempts) : null;
      const status = retry ? 'pending' : errorCode ? 'failed' : 'refunded';
      await tx.query(
        `update public.unmatched_charges set status = $2, attempts = attempts + 1,
           refund_operation_id = $3, last_error = $4, updated_at = now(),
           next_attempt_at = coalesce(now() + make_interval(secs => $5::integer), next_attempt_at)
         where provider_event_id = $1`,
        [charge.provider_event_id, status, operationId, errorCode, retryDelay],
      );
      return { status, eventId: charge.provider_event_id, errorCode };
    });
    if (result?.status === 'failed') {
      console.error('Unmatched charge refund failed', {
        eventId: /^[a-z0-9_.-]{1,255}$/i.test(result.eventId) ? result.eventId : undefined,
        code: result.errorCode,
      });
    }
    return result !== null;
  }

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
