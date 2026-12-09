import { randomUUID } from 'node:crypto';

import { feeCents } from '@jeeker/shared';

import {
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

export class InMemoryBookingRepository implements BookingRepository {
  readonly bookings = new Map<string, BookingRecord & { applicationId: string }>();

  constructor(private readonly applications: HireApplication[]) {}

  async find(userId: string, id: string): Promise<BookingRecord | null> {
    const row = this.bookings.get(id);
    if (!row || (row.clientId !== userId && row.workerId !== userId)) return null;
    const { booking, clientId, workerId } = row;
    return { booking, clientId, workerId };
  }

  async hire(clientId: string, applicationId: string): Promise<HireResult> {
    const application = this.applications.find((row) => row.applicationId === applicationId);
    if (!application) return 'not_found';
    if (application.clientId !== clientId) return 'forbidden';
    if (application.jobStatus !== 'open' || application.applicationStatus !== 'pending')
      return 'invalid_state';
    for (const row of this.bookings.values()) {
      if (row.applicationId === applicationId || row.booking.job_id === application.jobId)
        return 'invalid_state';
    }

    const { jobId, priceCents, currency } = application;
    const booking = unpaidBooking(randomUUID(), jobId, priceCents, feeCents(priceCents), currency);
    this.bookings.set(booking.id, {
      booking,
      applicationId,
      clientId,
      workerId: application.workerId,
    });
    return booking;
  }
}
