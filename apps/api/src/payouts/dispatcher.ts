import type { PaymentProvider } from '@jeeker/payments';
import { PAYOUT_MAX_ATTEMPTS, PAYOUT_SWEEP_SECONDS } from '@jeeker/shared';
import { Client } from 'pg';

import type { SystemDb } from '../db';
import { paymentRetryDelaySeconds } from '../payments/retry';

type PayoutRow = {
  booking_id: string;
  amount_cents: string;
  currency: string;
  idempotency_key: string;
  attempts: number;
};

export class PayoutDispatcher {
  private loggedLiveGate = false;

  constructor(
    private readonly db: SystemDb,
    private readonly provider: PaymentProvider,
    private readonly options: { mode: 'test' | 'live'; liveEnabled?: boolean },
  ) {}

  async dispatch(bookingId?: string): Promise<void> {
    if (this.options.mode === 'live') {
      if (!this.loggedLiveGate) {
        this.loggedLiveGate = true;
        console.info('Payouts left pending', this.options.liveEnabled
          ? 'payout_destination_unavailable'
          : 'live_payouts_disabled');
      }
      return;
    }

    try {
      while (await this.sendNext(bookingId)) {
        // Each payout gets its own transaction and row lock.
      }
    } catch {
      console.error('Payout dispatch transaction failed');
    }
  }

  private sendNext(bookingId?: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const { rows: [payout] } = await tx.query<PayoutRow>(
        `select booking_id, amount_cents, currency, idempotency_key, attempts from public.payouts
         where status = 'pending' and next_attempt_at <= now()
           ${bookingId === undefined ? '' : 'and booking_id = $1'}
         order by next_attempt_at, created_at, booking_id limit 1 for update skip locked`,
        bookingId === undefined ? [] : [bookingId],
      );
      if (!payout) return false;

      const cents = Number(payout.amount_cents);
      let operationId: string | null = null;
      let errorCode: string | null = null;
      if (!Number.isSafeInteger(cents) || cents <= 0) {
        errorCode = 'invalid_payout_amount';
      } else {
        try {
          // Keep the row locked through the call. The provider must honour the
          // same idempotency key if a crash rolls back the transaction after sending.
          const operation = await this.provider.releasePayout({
            destination: 'jeeker-test-recipient',
            amount: { cents, currency: payout.currency },
            reference: payout.booking_id,
            idempotencyKey: payout.idempotency_key,
          });
          operationId = operation.id;
        } catch {
          errorCode = 'payout_provider_error';
        }
      }

      const retry = errorCode === 'payout_provider_error' && payout.attempts + 1 < PAYOUT_MAX_ATTEMPTS;
      const retryDelaySeconds = retry ? paymentRetryDelaySeconds(payout.attempts) : null;
      const status = retry ? 'pending' : errorCode ? 'failed' : 'sent';
      await tx.query(
        `update public.payouts set status = $2, attempts = attempts + 1,
           provider_operation_id = $3, last_error = $4, updated_at = now(),
           next_attempt_at = coalesce(now() + make_interval(secs => $5::integer), next_attempt_at)
         where booking_id = $1`,
        [payout.booking_id, status, operationId, errorCode, retryDelaySeconds],
      );
      return true;
    });
  }

  /** LISTEN uses a session connection. The sweep also recovers missed notifications. */
  start(connectionString: string): () => void {
    let stopped = false;
    let listener: Client | undefined;
    let sweeping = false;

    const sweep = async () => {
      if (stopped || sweeping) return;
      sweeping = true;
      try {
        await this.dispatch();
      } finally {
        sweeping = false;
      }
    };

    const listen = async () => {
      if (stopped || listener) return;
      const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
      listener = client;
      const disconnect = () => {
        if (listener !== client) return;
        listener = undefined;
        void client.end().catch(() => {});
      };
      client.on('error', disconnect);
      client.on('end', disconnect);
      client.on('notification', ({ channel }) => {
        if (channel === 'payouts') void sweep();
      });
      try {
        await client.connect();
        await client.query('listen payouts');
        await sweep();
      } catch {
        disconnect();
        if (!stopped) console.warn('Payout listener unavailable');
      }
    };

    const tick = () => {
      void listen();
      void sweep();
    };
    const timer = setInterval(tick, PAYOUT_SWEEP_SECONDS * 1000);
    timer.unref();
    tick();

    return () => {
      stopped = true;
      clearInterval(timer);
      const client = listener;
      listener = undefined;
      void client?.end().catch(() => {});
    };
  }
}
