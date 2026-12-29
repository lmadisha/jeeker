import type { FailedPayment, FailedPaymentKind } from '@jeeker/shared';

export type RetryPaymentOutcome = 'queued' | 'not_found' | 'forbidden' | 'not_failed';

export interface FailedPaymentRepository {
  /** Oldest failure first, without the payments of the actor's own bookings. */
  list(actorId: string): Promise<FailedPayment[] | 'forbidden'>;
  retry(actorId: string, kind: FailedPaymentKind, id: string): Promise<RetryPaymentOutcome>;
}
