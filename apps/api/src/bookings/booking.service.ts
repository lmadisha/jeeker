import type { PaymentProvider } from '@jeeker/payments';
import type { BookingCheckoutResponse, HireApplicationResponse } from '@jeeker/shared';

import type { BookingRepository } from './booking.repository';

export class BookingService {
  constructor(
    private readonly bookings?: BookingRepository,
    private readonly paymentProvider?: PaymentProvider,
    webOrigin?: string,
  ) {
    // Parse at startup: a bad WEB_ORIGIN must fail here, not after a hire has committed a booking.
    this.webOrigin = webOrigin === undefined ? undefined : new URL(webOrigin).origin;
  }

  private readonly webOrigin?: string;

  // Without a provider a hire would commit a booking that can never be paid and blocks the job.
  get available() {
    return this.bookings !== undefined && this.paymentProvider !== undefined;
  }

  find(userId: string, id: string) {
    return this.bookings?.find(userId, id).then((record) => {
      if (!record) return null;
      const { booking } = record;
      const showAddress = ['funded', 'marked_done', 'completed', 'disputed'].includes(booking.status);
      return {
        ...record,
        booking: { ...booking, job: { ...booking.job, address: showAddress ? booking.job.address : null } },
      };
    });
  }

  list(userId: string) {
    return this.bookings?.list(userId);
  }

  async hire(clientId: string, applicationId: string) {
    const booking = await this.bookings!.hire(clientId, applicationId);
    if (typeof booking === 'string') return booking;

    const checkout = await this.createCheckout(booking);
    return typeof checkout === 'string'
      ? checkout
      : { booking, ...checkout } satisfies HireApplicationResponse;
  }

  async resumeCheckout(clientId: string, bookingId: string) {
    const record = await this.find(clientId, bookingId);
    if (!record) return 'not_found' as const;
    const { booking } = record;
    if (record.clientId !== clientId || booking.role !== 'client') return 'forbidden' as const;
    if (booking.status !== 'awaiting_payment') return 'invalid_state' as const;

    return this.createCheckout(booking);
  }

  private async createCheckout(
    booking: Pick<HireApplicationResponse['booking'], 'id' | 'total_cents' | 'currency'>,
  ): Promise<BookingCheckoutResponse | 'payment_provider_unavailable'> {
    try {
      const checkout = await this.paymentProvider!.createCheckout({
        reference: booking.id,
        amount: { cents: booking.total_cents, currency: booking.currency },
        idempotencyKey: `checkout:${booking.id}`,
        ...(this.webOrigin && {
          returnUrl: `${this.webOrigin}/bookings/${booking.id}/payment`,
        }),
      });
      return { checkout_url: checkout.url };
    } catch {
      return 'payment_provider_unavailable' as const;
    }
  }
}
