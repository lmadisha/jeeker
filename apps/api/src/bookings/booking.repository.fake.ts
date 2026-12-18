import { requirePhone } from '../accounts/phone-gate';
import { requireVerifiedEmail } from '../accounts/email-gate';
import type { UserRepository } from '../accounts/user.repository';
import { randomUUID } from 'node:crypto';

import { AUTO_RELEASE_HOURS, feeCents, isBookingDisputable, PAYMENT_WINDOW_MINUTES, paymentWindowClosed, PROOF_PHOTO_MAX_COUNT, type Booking, type BookingDispute, type BookingListItem, type HireApplicationResponse, type BookingReview } from '@jeeker/shared';

import {
  bookingPrivateDetails,
  bookingReadAmounts,
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type CancellationRecord,
  type CompletionError,
  type DisputeError,
  type HireApplication,
  type HireResult,
  type ProofUpload,
  type StoredProofPhoto,
  type ReviewResult,
} from './booking.repository';
import type { InMemoryBlockRepository } from '../blocks/block.repository.fake';
import type { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';

interface StoredBooking {
  booking: Omit<HireApplicationResponse['booking'], 'status' | 'expires_at' | 'funded_at'> &
    Pick<Booking, 'status' | 'expires_at' | 'funded_at'>;
  originalStartsAt: string;
  reviewWindowEndsAt?: string;
  applicationId: string;
  clientId: string;
  workerId: string;
}

export class InMemoryBookingRepository implements BookingRepository {
  private readonly disputes = new Map<string, BookingDispute>();
  private readonly reviews = new Map<string, Map<string, BookingReview>>();
  private readonly photos = new Map<string, StoredProofPhoto[]>();
  private readonly completion = new Map<string, Pick<Booking, 'marked_done_at' | 'auto_release_at'>>();
  readonly bookings = new Map<string, StoredBooking>();

  constructor(
    private readonly applications: HireApplication[],
    private readonly users: Pick<UserRepository, 'readEmail'> & Partial<Pick<UserRepository, 'findById'>>,
    private readonly notifications?: Pick<InMemoryNotificationRepository, 'add'>,
    private readonly blocks?: Pick<InMemoryBlockRepository, 'isBlockedBetween'>,
  ) {}

  private hasPhone = async (id: string) => Boolean((await this.users.findById?.(id))?.phone);
  private emailVerified = async (id: string) => (await this.users.readEmail(id)).emailVerified;

  private forUser(id: string, userId: string) {
    const row = this.bookings.get(id);
    if (!row || (row.clientId !== userId && row.workerId !== userId)) return null;
    const application = this.applications.find(({ applicationId }) => applicationId === row.applicationId)!;
    const role = row.clientId === userId ? 'client' : 'worker';
    if (role === 'worker' && row.booking.status === 'cancelled' && paymentWindowClosed(row.booking, Date.now())) return null;
    const job = application.job ?? {
      title: null, starts_at: new Date(application.startsAt).toISOString(), area: null, address: null,
    };
    const first_name = (role === 'client' ? application.workerFirstName : application.clientFirstName) ?? null;
    return { row, role, job, first_name, application } as const;
  }

  async findForCheckout(userId: string, id: string, requireWorker = false) {
    const record = await this.find(userId, id);
    if (record?.clientId !== userId) return record;
    const refusal = await requireVerifiedEmail(this.emailVerified, userId, requireWorker ? record.workerId : undefined);
    return refusal ?? await requirePhone(this.hasPhone, userId, record.workerId) ?? record;
  }

  async find(userId: string, id: string): Promise<BookingRecord | null> {
    const record = this.forUser(id, userId);
    if (!record) return null;
    const { row: { booking, clientId, workerId }, role, job, first_name, application } = record;
    const { fee_cents, total_cents, ...fields } = booking;
    const dispute = this.disputes.get(id);
    const reviews = this.reviews.get(id);
    const mine = reviews?.get(userId);
    const theirs = reviews?.get(role === 'client' ? workerId : clientId);
    const phone = role === 'client' ? application.workerPhone : application.clientPhone;
    return {
      clientId,
      workerId,
      photos: [...(this.photos.get(id) ?? [])],
      booking: {
        ...fields,
        original_starts_at: record.row.originalStartsAt,
        application_id: application.applicationId,
        marked_done_at: null,
        auto_release_at: null,
        ...this.completion.get(id),
        proof_photos: [],
        dispute: dispute ? {
          reason: dispute.reason, raised_by: dispute.raised_by, created_at: dispute.created_at, status: dispute.status,
        } : null,
        review: {
          mine: mine ? { ...mine } : null,
          theirs: theirs?.visible ? { ...theirs } : null,
          window_ends_at: record.row.reviewWindowEndsAt ?? null,
        },
        ...bookingReadAmounts(role, fee_cents, total_cents),
        ...bookingPrivateDetails(booking, role, job, first_name, phone),
        other_party: { id: role === 'client' ? workerId : clientId, first_name },
      },
    };
  }

  async raiseDispute(userId: string, id: string, reason: string, photos: string[]): Promise<BookingDispute | DisputeError> {
    const record = this.forUser(id, userId);
    if (!record) return 'not_found';
    if (this.disputes.has(id)) return 'already_disputed';
    if (!isBookingDisputable(record.row.booking.status)) return 'not_disputable';
    const dispute: BookingDispute = {
      id: randomUUID(), booking_id: id, raised_by: userId, reason, photos,
      status: 'open', created_at: new Date().toISOString(),
    };
    record.row.booking.status = 'disputed';
    this.disputes.set(id, dispute);
    return dispute;
  }

  async findCancellation(userId: string, id: string): Promise<CancellationRecord | null> {
    const row = this.bookings.get(id);
    if (!row || (row.clientId !== userId && row.workerId !== userId)) return null;
    const { booking, clientId, workerId, originalStartsAt } = row;
    return {
      clientId, workerId, status: booking.status, startsAt: Date.parse(originalStartsAt),
      fundedAt: booking.funded_at === null ? null : Date.parse(booking.funded_at),
      priceCents: booking.price_cents, feeCents: booking.fee_cents, currency: booking.currency,
    };
  }

  async submitReview(userId: string, id: string, stars: number, comment: string | null): Promise<ReviewResult> {
    const record = this.forUser(id, userId);
    if (!record) return 'not_found';
    const { booking, reviewWindowEndsAt } = record.row;
    const now = Date.now();
    if (booking.status !== 'completed' || !reviewWindowEndsAt || now >= Date.parse(reviewWindowEndsAt))
      return 'not_reviewable';
    const reviews = this.reviews.get(id) ?? new Map<string, BookingReview>();
    if (reviews.has(userId)) return 'already_reviewed';
    const review = { id: randomUUID(), stars, comment, visible: false, created_at: new Date(now).toISOString() };
    reviews.set(userId, review);
    this.reviews.set(id, reviews);
    if (reviews.size === 2) {
      for (const entry of reviews.values()) entry.visible = true;
    }
    return { ...review };
  }

  async markDone(userId: string, id: string): Promise<{ id: string } | 'invalid_state'> {
    const record = this.forUser(id, userId);
    if (!record || record.row.workerId !== userId || record.row.booking.status !== 'funded')
      return 'invalid_state';
    const now = Date.now();
    record.row.booking.status = 'marked_done';
    this.completion.set(id, {
      marked_done_at: new Date(now).toISOString(),
      auto_release_at: new Date(now + AUTO_RELEASE_HOURS * 60 * 60 * 1000).toISOString(),
    });
    return { id };
  }

  async checkProofUpload(userId: string, id: string): Promise<CompletionError | null> {
    const record = this.forUser(id, userId);
    if (!record) return 'not_found';
    if (record.row.workerId !== userId) return 'forbidden';
    if (record.row.booking.status !== 'funded') return 'invalid_state';
    const count = this.photos.get(id)?.length ?? 0;
    return count >= PROOF_PHOTO_MAX_COUNT ? 'photo_limit' : null;
  }

  async addProofPhoto(userId: string, id: string, photo: ProofUpload, store?: () => Promise<void>) {
    await store?.();
    const record = this.forUser(id, userId);
    if (!record || record.row.workerId !== userId || record.row.booking.status !== 'funded')
      return 'invalid_state' as const;
    const photos = this.photos.get(id) ?? [];
    if (photos.length >= PROOF_PHOTO_MAX_COUNT) return 'photo_limit' as const;
    const stored = { id: randomUUID(), objectPath: photo.objectPath };
    this.photos.set(id, [...photos, stored]);
    return stored;
  }

  storeDisputePhoto(_userId: string, store: () => Promise<void>) {
    return store();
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
    if (this.blocks?.isBlockedBetween(clientId, application.workerId)) return 'blocked';
    if (application.jobStatus !== 'open' || application.applicationStatus !== 'pending')
      return 'invalid_state';
    for (const row of this.bookings.values()) {
      if (row.booking.status === 'cancelled' || row.booking.status === 'refunded') continue;
      if (row.applicationId === applicationId || row.booking.job_id === application.jobId)
        return 'invalid_state';
    }

    const refusal = await requireVerifiedEmail(this.emailVerified, clientId, application.workerId);
    if (refusal) return refusal;
    const phoneRefusal = await requirePhone(this.hasPhone, clientId, application.workerId);
    if (phoneRefusal) return phoneRefusal;
    const { jobId, priceCents, currency } = application;
    const expiresAt = new Date(Date.now() + PAYMENT_WINDOW_MINUTES * 60_000).toISOString();
    const booking = unpaidBooking(randomUUID(), jobId, priceCents, feeCents(priceCents), currency, expiresAt);
    this.bookings.set(booking.id, {
      booking,
      originalStartsAt: new Date(application.startsAt).toISOString(),
      applicationId,
      clientId,
      workerId: application.workerId,
    });
    await this.notifications?.add({
      userId: application.workerId, kind: 'hire', path: `/bookings/${booking.id}`,
      params: { job_title: application.job?.title ?? undefined },
    });
    return booking;
  }
}
