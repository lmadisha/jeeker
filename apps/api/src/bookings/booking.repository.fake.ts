import { randomUUID } from 'node:crypto';

import { feeCents } from '@jeeker/shared';

import {
  unpaidBooking,
  type Booking,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

export class InMemoryBookingRepository implements BookingRepository {
  readonly bookings = new Map<string, Booking & { applicationId: string; jobId: string }>();

  constructor(private readonly applications: HireApplication[]) {}

  async hire(clientId: string, applicationId: string): Promise<HireResult> {
    const application = this.applications.find((row) => row.applicationId === applicationId);
    if (!application) return 'not_found';
    if (application.clientId !== clientId) return 'forbidden';
    if (application.jobStatus !== 'open' || application.applicationStatus !== 'pending')
      return 'invalid_state';
    for (const booking of this.bookings.values()) {
      if (booking.applicationId === applicationId || booking.jobId === application.jobId)
        return 'invalid_state';
    }

    const { jobId, priceCents, currency } = application;
    const booking = unpaidBooking(randomUUID(), priceCents, feeCents(priceCents), currency);
    this.bookings.set(booking.id, { ...booking, applicationId, jobId });
    return booking;
  }
}
