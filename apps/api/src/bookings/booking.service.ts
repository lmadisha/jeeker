import type { PaymentProvider } from '@jeeker/payments';
import type { HireApplicationResponse } from '@jeeker/shared';

import type { BookingRepository } from './booking.repository';

export class BookingService {
  constructor(
    private readonly bookings?: BookingRepository,
    private readonly paymentProvider?: PaymentProvider,
  ) {}

  // Without a provider a hire would commit a booking that can never be paid and blocks the job.
  get available() {
    return this.bookings !== undefined && this.paymentProvider !== undefined;
  }

  async hire(clientId: string, applicationId: string) {
    const booking = await this.bookings!.hire(clientId, applicationId);
    if (typeof booking === 'string') return booking;

    try {
      const checkout = await this.paymentProvider!.createCheckout({
        reference: booking.id,
        amount: { cents: booking.total_cents, currency: booking.currency },
        idempotencyKey: `checkout:${booking.id}`,
      });
      return { booking, checkout_url: checkout.url } satisfies HireApplicationResponse;
    } catch {
      return 'payment_provider_unavailable' as const;
    }
  }
}
