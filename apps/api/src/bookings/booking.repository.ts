import type { HireApplicationResponse, Job, JobApplication } from '@jeeker/shared';

export type Booking = HireApplicationResponse['booking'];
export type HireResult = Booking | 'not_found' | 'forbidden' | 'invalid_state';

export interface BookingRepository {
  hire(clientId: string, applicationId: string): Promise<HireResult>;
}

export interface HireApplication {
  applicationId: string;
  jobId: string;
  clientId: string;
  workerId: string;
  jobStatus: Job['status'];
  applicationStatus: JobApplication['status'];
  priceCents: number;
  currency: Booking['currency'];
  startsAt: string | Date;
}

export function unpaidBooking(
  id: string,
  price: number,
  fee: number,
  currency: Booking['currency'],
): Booking {
  return {
    id,
    status: 'awaiting_payment',
    price_cents: price,
    fee_cents: fee,
    total_cents: price + fee,
    currency,
    expires_at: null,
  };
}
