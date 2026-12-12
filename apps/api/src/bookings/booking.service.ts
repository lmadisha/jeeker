import { createHash, randomUUID } from 'node:crypto';

import type { PaymentProvider } from '@jeeker/payments';
import { cancellationQuote, paymentWindowClosed, PROFILE_PHOTO_READ_TTL_SECONDS, type Booking, type BookingCancellationQuoteResponse, type BookingCheckoutResponse, type CheckoutReturnTo, type HireApplicationResponse } from '@jeeker/shared';

import type { StorageAdapter } from '../adapters/storage';
import type { SystemDb } from '../db';
import type { PayoutDispatcher } from '../payouts/dispatcher';
import type { BookingRecord, BookingRepository, CancellationRecord, CompletionError, StoredProofPhoto } from './booking.repository';

/** Parse the app return base at startup: a `scheme://` app link, or http(s) on localhost for local dev only. */
export function appReturnBase(value = 'jeeker://') {
  const url = new URL(value);
  const web = /^https?:$/.test(url.protocol);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || ['javascript:', 'data:', 'file:', 'blob:'].includes(url.protocol) ||
    (web && !['localhost', '127.0.0.1'].includes(url.hostname)))
    throw new Error('APP_RETURN_URL must be an app link such as jeeker://');
  return value.endsWith('/') ? value : `${value}/`;
}

export class BookingService {
  constructor(
    private readonly bookings?: BookingRepository,
    private readonly paymentProvider?: PaymentProvider,
    webOrigin?: string,
    readonly storage?: StorageAdapter,
    private readonly now = Date.now,
    private readonly systemDb?: SystemDb,
    private readonly payouts?: PayoutDispatcher,
    appReturnUrl?: string,
  ) {
    this.appReturn = appReturnBase(appReturnUrl);
    // Parse at startup: a bad WEB_ORIGIN must fail here, not after a hire has committed a booking.
    this.webOrigin = webOrigin === undefined ? undefined : new URL(webOrigin).origin;
  }

  private readonly webOrigin?: string;
  private readonly appReturn: string;

  // Without a provider a hire would commit a booking that can never be paid and blocks the job.
  get available() {
    return this.bookings !== undefined && this.paymentProvider !== undefined;
  }

  find(userId: string, id: string) {
    return this.bookings?.find(userId, id);
  }

  findCancellation(userId: string, id: string) {
    return this.bookings?.findCancellation(userId, id);
  }

  quoteCancellation(record: CancellationRecord, userId: string): BookingCancellationQuoteResponse | 'not_cancellable' {
    const now = this.now();
    const { status, startsAt, fundedAt, priceCents, feeCents, currency } = record;
    if (status !== 'funded' || fundedAt === null || now >= startsAt) return 'not_cancellable';
    const by = userId === record.clientId ? 'client' : 'worker';
    return {
      quote: {
        ...cancellationQuote({ by, now, startsAt, fundedAt, priceCents, feeCents }),
        currency, quoted_at: new Date(now).toISOString(),
      },
    };
  }

  submitReview(userId: string, id: string, stars: number, comment: string | null) {
    return this.bookings!.submitReview(userId, id, stars, comment);
  }

  list(userId: string) {
    return this.bookings?.list(userId);
  }

  get readable() {
    return this.bookings !== undefined;
  }

  async withProofPhotos({ booking, photos }: BookingRecord) {
    if (!this.storage) return { ...booking, proof_photos: [] };
    try {
      const proof_photos = await Promise.all(photos.map((photo) => this.signPhoto(photo)));
      return { ...booking, proof_photos };
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      const safeCode = String(typeof code === 'number' || typeof code === 'string' ? code : '');
      console.warn('Booking proof URL signing failed', booking.id,
        /^[A-Z0-9_]{1,32}$/.test(safeCode) ? safeCode : 'unknown');
      return { ...booking, proof_photos: [] };
    }
  }

  async signPhoto(photo: StoredProofPhoto) {
    return {
      id: photo.id,
      url: await this.storage!.signedReadUrl(photo.objectPath, PROFILE_PHOTO_READ_TTL_SECONDS),
    };
  }

  private async fundedWorker(userId: string, id: string): Promise<BookingRecord | CompletionError> {
    const record = await this.find(userId, id);
    if (!record) return 'not_found';
    if (record.workerId !== userId) return 'forbidden';
    if (record.booking.status !== 'funded') return 'invalid_state';
    return record;
  }

  private async canMarkDone(userId: string, id: string): Promise<CompletionError | null> {
    const record = await this.fundedWorker(userId, id);
    if (typeof record === 'string') return record;
    return this.now() < Date.parse(record.booking.job.starts_at) ? 'not_started' : null;
  }

  async markDone(userId: string, id: string): Promise<{ id: string } | CompletionError> {
    const rejection = await this.canMarkDone(userId, id);
    if (rejection) return rejection;
    const result = await this.bookings!.markDone(userId, id);
    if (result !== 'invalid_state') return result;
    // The update has rolled back. Check the current state in a fresh transaction.
    return (await this.canMarkDone(userId, id)) ?? 'invalid_state';
  }

  async confirm(clientId: string, id: string) {
    const record = await this.find(clientId, id);
    if (!record) return 'not_found' as const;
    if (record.clientId !== clientId) return 'forbidden' as const;
    if (record.booking.status !== 'marked_done') return 'invalid_state' as const;
    if (!this.systemDb) return 'bookings_unavailable' as const;

    const outcome = await this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ outcome: string }>(
        'select public.release_booking($1) as outcome', [id],
      );
      return row?.outcome;
    });
    if (outcome !== 'released' && outcome !== 'already_completed') return 'invalid_state' as const;
    await this.payouts?.dispatch(id);
    return { id };
  }

  checkProofUpload(userId: string, id: string) {
    return this.bookings!.checkProofUpload(userId, id);
  }

  async uploadProofPhoto(
    userId: string, id: string, bytes: Uint8Array, format: { ext: string; type: string },
  ): Promise<StoredProofPhoto | CompletionError> {
    const storage = this.storage!;
    const objectPath = `bookings/${id}/proof/${randomUUID()}.${format.ext}`;
    await storage.put(objectPath, bytes, format.type);

    let stored = false;
    try {
      const result = await this.bookings!.addProofPhoto(userId, id, {
        objectPath,
        contentType: format.type,
        sizeBytes: bytes.byteLength,
      });
      stored = typeof result !== 'string';
      return result;
    } finally {
      if (!stored) {
        try {
          await storage.delete(objectPath);
        } catch {
          // Preserve the original insert failure when cleanup is unavailable.
        }
      }
    }
  }

  private disputePhotoPrefix(userId: string, id: string) {
    const actor = createHash('sha256').update(userId).digest('hex');
    return `bookings/${id}/disputes/${actor}/`;
  }

  async uploadDisputePhoto(userId: string, id: string, bytes: Uint8Array, format: { ext: string; type: string }) {
    const key = `${this.disputePhotoPrefix(userId, id)}${randomUUID()}.${format.ext}`;
    await this.storage!.put(key, bytes, format.type);
    return { key };
  }

  async raiseDispute(userId: string, id: string, reason: string, photos: string[]) {
    if (photos.length > 0) {
      if (!this.storage) return 'storage_unavailable';
      const prefix = this.disputePhotoPrefix(userId, id);
      if (photos.some((key) => !key.startsWith(prefix) ||
        !/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key.slice(prefix.length)))) return 'invalid_photos';
      const present = await Promise.all(photos.map((key) => this.storage!.exists(key)));
      if (present.includes(false)) return 'invalid_photos';
    }
    return this.bookings!.raiseDispute(userId, id, reason, photos);
  }

  async hire(clientId: string, applicationId: string, returnTo: CheckoutReturnTo = 'web') {
    const booking = await this.bookings!.hire(clientId, applicationId);
    if (typeof booking === 'string') return booking;

    const checkout = await this.createCheckout(booking, returnTo);
    return typeof checkout === 'string'
      ? checkout
      : { booking, ...checkout } satisfies HireApplicationResponse;
  }

  async payableBooking(clientId: string, bookingId: string) {
    const record = await this.find(clientId, bookingId);
    if (!record) return 'not_found' as const;
    const { booking } = record;
    if (record.clientId !== clientId || booking.role !== 'client') return 'forbidden' as const;
    if (paymentWindowClosed(booking, this.now())) return 'payment_window_closed' as const;
    if (booking.status !== 'awaiting_payment') return 'invalid_state' as const;
    return booking;
  }

  async createCheckout(
    booking: Pick<Booking, 'id' | 'currency' | 'expires_at'> & { total_cents: number },
    returnTo: CheckoutReturnTo = 'web',
  ): Promise<BookingCheckoutResponse | 'payment_provider_unavailable'> {
    try {
      const checkout = await this.paymentProvider!.createCheckout({
        reference: booking.id,
        amount: { cents: booking.total_cents, currency: booking.currency },
        idempotencyKey: `checkout:${booking.id}`,
        expiresAt: booking.expires_at ?? undefined,
        ...(returnTo === 'app'
          ? { returnUrl: `${this.appReturn}bookings/${booking.id}/payment` }
          : this.webOrigin && { returnUrl: `${this.webOrigin}/bookings/${booking.id}/payment` }),
      });
      return { checkout_url: checkout.url };
    } catch {
      return 'payment_provider_unavailable' as const;
    }
  }
}
