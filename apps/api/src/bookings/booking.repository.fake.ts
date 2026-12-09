import { randomUUID } from 'node:crypto';

import { feeCents, type Booking, type BookingListItem, type HireApplicationResponse } from '@jeeker/shared';

import {
  bookingReadAmounts,
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type HireApplication,
  type HireResult,
} from './booking.repository';

interface StoredBooking {
  booking: Omit<HireApplicationResponse['booking'], 'status' | 'expires_at' | 'funded_at'> &
    Pick<Booking, 'status' | 'expires_at' | 'funded_at'>;
  applicationId: string;
  clientId: string;
  workerId: string;
}

export class InMemoryBookingRepository implements BookingRepository {
  readonly bookings = new Map<string, StoredBooking>();

  constructor(private readonly applications: HireApplication[]) {}

  private forUser(id: string, userId: string) {
    const row = this.bookings.get(id);
    if (!row || (row.clientId !== userId && row.workerId !== userId)) return null;
    const application = this.applications.find(({ applicationId }) => applicationId === row.applicationId)!;
    const role = row.clientId === userId ? 'client' : 'worker';
    const job = application.job ?? {
      title: null, starts_at: new Date(application.startsAt).toISOString(), area: null, address: null,
    };
    const first_name = (role === 'client' ? application.workerFirstName : application.clientFirstName) ?? null;
    return { row, role, job, first_name } as const;
  }

  async find(userId: string, id: string): Promise<BookingRecord | null> {
    const record = this.forUser(id, userId);
    if (!record) return null;
    const { row: { booking, clientId, workerId }, role, job, first_name } = record;
    const { fee_cents, total_cents, ...fields } = booking;
    const showAddress = ['funded', 'marked_done', 'completed', 'disputed'].includes(booking.status);
    return {
      clientId,
      workerId,
      booking: {
        ...fields,
        ...bookingReadAmounts(role, fee_cents, total_cents),
        job: { ...job, address: showAddress ? job.address : null },
        other_party: { id: role === 'client' ? workerId : clientId, first_name },
      },
    };
  }

  async list(userId: string): Promise<BookingListItem[]> {
    return [...this.bookings.keys()].flatMap((id): BookingListItem[] => {
      const record = this.forUser(id, userId);
      if (!record) return [];
      const { row: { booking }, role, job, first_name } = record;
      const { status, price_cents, fee_cents, total_cents, currency } = booking;
      return [{
        id, status, price_cents, currency,
        ...bookingReadAmounts(role, fee_cents, total_cents),
        job: { title: job.title, starts_at: job.starts_at },
        other_party: { first_name },
      }];
    }).sort((a, b) => Date.parse(b.job.starts_at) - Date.parse(a.job.starts_at) || a.id.localeCompare(b.id));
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
