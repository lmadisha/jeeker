import type { PayoutDispatcher } from '../payouts/dispatcher';
import type { CancelOutcome, CancellationRepository } from './cancellation.repository';
import type { RefundDispatcher } from './refund-dispatcher';

export class CancellationService {
  constructor(
    private readonly repository?: CancellationRepository,
    private readonly dispatchers: { refunds?: RefundDispatcher; payouts?: PayoutDispatcher } = {},
    private readonly now = Date.now,
  ) {}

  get available() {
    return this.repository !== undefined;
  }

  async cancel(userId: string, bookingId: string, refundCents: number): Promise<CancelOutcome> {
    const outcome = await this.repository!.cancel({ bookingId, userId, refundCents, now: this.now() });
    if (typeof outcome !== 'string' && 'cancellation' in outcome) {
      // After commit. Neither call throws; a failure leaves the row pending for the sweep.
      await this.dispatchers.refunds?.dispatch(bookingId);
      await this.dispatchers.payouts?.dispatch(bookingId);
    }
    return outcome;
  }
}
