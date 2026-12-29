import type { FailedPayment, FailedPaymentKind } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import type { FailedPaymentRepository, RetryPaymentOutcome } from './failed-payment.repository';

type Row = {
  kind: FailedPaymentKind; id: string; booking_id: string | null; reference: string; provider_event_id: string | null;
  job_title: string | null; amount_cents: string; currency: string; reason: FailedPayment['reason'];
  attempts: number; last_error: string | null; failed_at: Date;
};

export class PostgresFailedPaymentRepository implements FailedPaymentRepository {
  constructor(private readonly db: Db) {}

  async list(actorId: string) {
    try {
      return await this.db.asUser(actorId, async (tx) => {
        const { rows } = await tx.query<Row>('select * from public.read_failed_payments()');
        return rows.map((row): FailedPayment => ({
          kind: row.kind, id: row.id, bookingId: row.booking_id, reference: row.reference,
          providerEventId: row.provider_event_id, jobTitle: row.job_title, amountCents: Number(row.amount_cents),
          currency: row.currency, reason: row.reason, attempts: row.attempts, errorCode: row.last_error,
          failedAt: row.failed_at.toISOString(),
        }));
      });
    } catch (error) {
      if (error instanceof DbError && error.code === '42501') return 'forbidden' as const;
      throw error;
    }
  }

  async retry(actorId: string, kind: FailedPaymentKind, id: string): Promise<RetryPaymentOutcome> {
    try {
      return await this.db.asUser(actorId, async (tx): Promise<RetryPaymentOutcome> => {
        await tx.query('select public.retry_failed_payment($1, $2)', [kind, id]);
        return 'queued';
      });
    } catch (error) {
      if (error instanceof DbError) {
        switch (error.code) {
          case '42501': return 'forbidden';
          case 'P0002': return 'not_found';
          case 'JK005': return 'not_failed';
        }
      }
      throw error;
    }
  }
}
