import { sendPhoneRefusal } from '../accounts/phone-gate';
import { sendEmailRefusal } from '../accounts/email-gate';
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { APP_MATRIX, can, DISPUTE_PHOTO_MAX_COUNT, DISPUTE_REASON_MAX_CHARS, DISPUTE_REASON_MIN_CHARS, isBookingDisputable, PROFILE_PHOTO_MAX_BYTES, REVIEW_COMMENT_MAX_CHARS, type BookingCancelResponse, type BookingDetailResponse, type BookingListResponse, type CheckoutReturnTo, type PermissionUser, type RaiseDisputeResponse } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendDenied, sendError, sendJson } from '../http';
import { readImage } from '../image-upload';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { CancellationService } from '../cancellations/cancellation.service';
import type { CompletionError, ReviewResult } from './booking.repository';
import type { BookingService } from './booking.service';

type HireResult = Awaited<ReturnType<BookingService['hire']>>;
type CheckoutResult = Awaited<ReturnType<BookingService['createCheckout']>>;

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Application not found.');

const unavailable = (response: ServerResponse) =>
  sendError(response, 503, 'bookings_unavailable', 'Bookings are unavailable.');

const hireDenied = (response: ServerResponse, me: PermissionUser) =>
  sendDenied(response, me, 'Your account may not do this.', {
    permission: 'bookings.hire',
    level_required: 2,
  });

const viewDenied = (response: ServerResponse, me: PermissionUser) =>
  sendDenied(response, me, 'Your account may not do this.', {
    permission: 'bookings.view',
    level_required: 2,
  });

const missingBooking = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Booking not found.');

function completionError(response: ServerResponse, error: CompletionError) {
  if (error === 'not_found') return missingBooking(response);
  if (error === 'forbidden') return sendError(response, 403, error, 'Only the worker can do this.');
  if (error === 'not_started') {
    return sendError(response, 409, 'invalid_state', 'The job has not started.', { reason: error });
  }
  if (error === 'photo_limit') {
    return sendError(response, 409, 'invalid_state', 'The booking already has the maximum number of photos.', { reason: error });
  }
  return sendError(response, 409, error, 'The booking is no longer funded.');
}

// Only a fixed choice is accepted: the API picks the URL, never the caller.
function returnTo(body: unknown): CheckoutReturnTo | undefined {
  if (body === undefined) return 'web';
  const value = body && typeof body === 'object' && !Array.isArray(body) ? (body as { return_to?: unknown }).return_to : null;
  return value === undefined ? 'web' : value === 'app' || value === 'web' ? value : undefined;
}

export function createBookingRoutes({
  accounts,
  bookings,
  cancellations,
}: {
  accounts: AccountService;
  bookings: BookingService;
  cancellations: CancellationService;
}) {
  // A hire can commit before checkout fails, so replay provider failures as well as successes.
  const mutate = createMutationReplay<HireResult>(
    (result) => typeof result !== 'string' || result === 'payment_provider_unavailable',
  );
  // Resume commits nothing, so a provider failure must stay retryable with the same key.
  const resume = createMutationReplay<CheckoutResult>((result) => typeof result !== 'string');

  const complete = createMutationReplay<Awaited<ReturnType<BookingService['markDone']>>>(
    (result) => typeof result !== 'string',
  );
  const confirmReplay = createMutationReplay<Awaited<ReturnType<BookingService['confirm']>>>(
    (result) => typeof result !== 'string',
  );
  // Only a committed cancellation replays. A stale quote or a refusal stays retryable.
  const cancelReplay = createMutationReplay<Awaited<ReturnType<CancellationService['cancel']>>>(
    (result) => typeof result !== 'string' && 'cancellation' in result,
  );
  const reviewReplay = createMutationReplay<ReviewResult>((result) => typeof result !== 'string');
  const upload = createMutationReplay<Awaited<ReturnType<BookingService['uploadProofPhoto']>>>(
    (result) => typeof result !== 'string',
  );

  const disputeReplay = createMutationReplay<Awaited<ReturnType<BookingService['raiseDispute']>>>(
    (result) => typeof result !== 'string',
  );
  const disputeUpload = createMutationReplay<Awaited<ReturnType<BookingService['uploadDisputePhoto']>>>(() => true);

  async function disputeActor(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const permitted = can(me, 'disputes.raise', { partyIds: [me.id], ownerId: me.id });
    if (!isJobId(rawId)) return missingBooking(response);
    if (!bookings.readable) return unavailable(response);
    const id = rawId.toLowerCase();
    const record = await bookings.find(me.id, id);
    if (!record || ![record.clientId, record.workerId].includes(me.id)) return missingBooking(response);
    if (!permitted || !can(me, 'disputes.raise', { partyIds: [record.clientId, record.workerId], ownerId: record.clientId })) {
      return sendDenied(response, me, 'Your account may not do this.', { permission: 'disputes.raise' });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    return { me, id, booking: record.booking };
  }

  async function dispute(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const context = await disputeActor(request, response, rawId);
    if (!context) return;
    const { me, id } = context;
    return disputeReplay(request, response, me.id, `bookings.dispute:${id}`, (body) => {
      const input = body as { reason?: unknown; photos?: unknown } | null | undefined;
      const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
      const length = [...reason].length;
      if (length < DISPUTE_REASON_MIN_CHARS || length > DISPUTE_REASON_MAX_CHARS || reason.includes('\0'))
        return { field: 'reason' };
      const photos = input?.photos === undefined ? [] : input.photos;
      if (!Array.isArray(photos) || photos.length > DISPUTE_PHOTO_MAX_COUNT ||
        photos.some((key) => typeof key !== 'string') || new Set(photos).size !== photos.length)
        return { field: 'photos' };
      return { run: () => bookings.raiseDispute(me.id, id, reason, photos) };
    }, (result) => {
      if (result === 'not_found') return missingBooking(response);
      if (result === 'not_disputable') return sendError(response, 409, result, 'This booking can no longer be disputed.');
      if (result === 'already_disputed') return sendError(response, 409, result, 'This booking already has a dispute.');
      if (result === 'invalid_photos') return invalid(response, 'photos');
      if (result === 'storage_unavailable') return sendError(response, 503, result, 'Photo storage is unavailable.');
      sendJson(response, 201, { dispute: result } satisfies RaiseDisputeResponse);
    }, { requireKey: true });
  }

  async function disputePhoto(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const context = await disputeActor(request, response, rawId);
    if (!context) return;
    const { me, id, booking } = context;
    if (!bookings.storage) return sendError(response, 503, 'storage_unavailable', 'Photo storage is unavailable.');
    const operation = `bookings.dispute_photos:${id}`;
    if (!disputeUpload.has(request, me.id, operation) && !isBookingDisputable(booking.status)) {
      const code = booking.dispute ? 'already_disputed' : 'not_disputable';
      return sendError(response, 409, code, 'This booking cannot accept dispute photos.');
    }
    const image = await readImage(request, response, PROFILE_PHOTO_MAX_BYTES, 'The dispute photo exceeds the size limit.');
    if (!image) return;
    return disputeUpload(request, response, me.id, operation,
      () => ({ run: () => bookings.uploadDisputePhoto(me.id, id, image.bytes, image.format) }),
      (result) => sendJson(response, 201, result),
      { body: createHash('sha256').update(image.bytes).digest('hex'), requireKey: true });
  }

  async function completionActor(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.mark_done', { partyIds: [me.id] })) {
      sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.mark_done', level_required: 2,
      });
      return;
    }
    if (!mutationKey(request)) {
      invalid(response, 'idempotency_key');
      return;
    }
    return me;
  }

  async function markDone(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await completionActor(request, response);
    if (!me) return;
    if (!isJobId(rawId)) return missingBooking(response);
    if (!bookings.readable) return unavailable(response);
    const id = rawId.toLowerCase();
    return complete(request, response, me.id, `bookings.mark_done:${id}`,
      () => ({ run: () => bookings.markDone(me.id, id) }),
      async (result) => {
        if (typeof result === 'string') return completionError(response, result);
        const record = await bookings.find(me.id, result.id);
        if (!record) return missingBooking(response);
        sendJson(response, 200, { booking: await bookings.withProofPhotos(record) } satisfies BookingDetailResponse);
      }, { requireKey: true });
  }

  async function confirm(request: IncomingMessage, response: ServerResponse, rawId: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.confirm', { ownerId: me.id })) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.confirm',
        level_required: APP_MATRIX['bookings.confirm'].client.findIndex((scope) => scope !== 'no') + 1,
      });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!isJobId(rawId)) return missingBooking(response);
    if (!bookings.readable) return unavailable(response);

    const id = rawId.toLowerCase();
    return confirmReplay(request, response, me.id, `bookings.confirm:${id}`,
      () => ({ run: () => bookings.confirm(me.id, id) }),
      async (result) => {
        if (result === 'not_found') return missingBooking(response);
        if (result === 'forbidden') return sendError(response, 403, result, 'Only the client can confirm this booking.');
        if (result === 'invalid_state') return sendError(response, 409, result, 'The booking is no longer awaiting confirmation.');
        if (result === 'bookings_unavailable') return unavailable(response);
        const record = await bookings.find(me.id, result.id);
        if (!record) return missingBooking(response);
        sendJson(response, 200, { booking: await bookings.withProofPhotos(record) } satisfies BookingDetailResponse);
      }, { requireKey: true });
  }

  async function proofPhoto(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await completionActor(request, response);
    if (!me) return;
    if (!bookings.storage) return sendError(response, 503, 'storage_unavailable', 'Photo storage is unavailable.');
    if (!isJobId(rawId)) return missingBooking(response);
    if (!bookings.readable) return unavailable(response);
    const id = rawId.toLowerCase();
    const operation = `bookings.proof_photos:${id}`;
    let checked = false;
    if (!upload.has(request, me.id, operation)) {
      const rejection = await bookings.checkProofUpload(me.id, id);
      if (rejection && !upload.has(request, me.id, operation)) return completionError(response, rejection);
      checked = rejection === null;
    }
    const image = await readImage(request, response, PROFILE_PHOTO_MAX_BYTES, 'The proof photo exceeds the size limit.');
    if (!image) return;
    const { bytes, format } = image;
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    return upload(request, response, me.id, operation,
      () => ({
        run: async () => {
          // An in-flight replay can fail and leave the cache while this request reads its body.
          const rejection = checked ? null : await bookings.checkProofUpload(me.id, id);
          return rejection ?? bookings.uploadProofPhoto(me.id, id, bytes, format);
        },
      }),
      async (result) => {
        if (typeof result === 'string') return completionError(response, result);
        sendJson(response, 201, await bookings.signPhoto(result));
      }, { body: fingerprint, requireKey: true });
  }

  async function submitReview(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const denied = () => sendDenied(response, me, 'Your account may not do this.', {
      permission: 'reviews.create', level_required: 2,
    });
    const allowed = can(me, 'reviews.create', { partyIds: [me.id] });
    if (!isJobId(rawId)) return missingBooking(response);
    if (!bookings.readable) return allowed ? unavailable(response) : denied();
    const id = rawId.toLowerCase();

    const record = await bookings.find(me.id, id);
    if (!record || ![record.clientId, record.workerId].includes(me.id)) return missingBooking(response);
    if (!allowed) return denied();
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    return reviewReplay(request, response, me.id, `bookings.review:${id}`, (body) => {
      const { stars, comment } = (body ?? {}) as { stars?: unknown; comment?: unknown };
      if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5)
        return { field: 'stars' };
      if (comment !== undefined && (typeof comment !== 'string' || [...comment].length > REVIEW_COMMENT_MAX_CHARS || comment.includes('\0')))
        return { field: 'comment' };
      return { run: () => bookings.submitReview(me.id, id, stars, comment?.trim() || null) };
    }, (result) => {
      if (result === 'not_found') return missingBooking(response);
      if (result === 'permission_denied') return denied();
      if (result === 'not_reviewable') return sendError(response, 409, result, 'This booking is not open for reviews.');
      if (result === 'already_reviewed') return sendError(response, 409, result, 'You already reviewed this booking.');
      sendJson(response, 201, { review: result });
    }, { requireKey: true });
  }

  async function find(request: IncomingMessage, response: ServerResponse, id: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!isJobId(id)) return missingBooking(response);
    const allowed = can(me, 'bookings.view', { partyIds: [me.id] }, 'read');
    const pending = bookings.find(me.id, id.toLowerCase());
    if (!pending) return unavailable(response);

    const record = await pending;
    if (!record) return missingBooking(response);
    const { clientId, workerId } = record;
    const partyIds = [clientId, workerId];
    // RLS can allow staff to read bookings. This route only serves the parties.
    if (!partyIds.includes(me.id)) return missingBooking(response);
    if (!allowed)
      return viewDenied(response, me);
    sendJson(response, 200, { booking: await bookings.withProofPhotos(record) } satisfies BookingDetailResponse);
  }

  async function cancellationQuote(request: IncomingMessage, response: ServerResponse, id: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.cancel', { partyIds: [me.id] }, 'read')) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.cancel',
        level_required: 2,
      });
    }
    if (!isJobId(id)) return missingBooking(response);
    const pending = bookings.findCancellation(me.id, id.toLowerCase());
    if (!pending) return unavailable(response);
    const record = await pending;
    if (!record) return missingBooking(response);
    const partyIds = [record.clientId, record.workerId];
    if (!partyIds.includes(me.id)) return missingBooking(response);
    if (!can(me, 'bookings.cancel', { ownerId: record.clientId, partyIds }, 'read')) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.cancel', level_required: 2,
      });
    }
    const result = bookings.quoteCancellation(record, me.id);
    if (result === 'not_cancellable')
      return sendError(response, 409, result, 'This booking can no longer be cancelled.');
    sendJson(response, 200, result);
  }

  async function cancel(request: IncomingMessage, response: ServerResponse, rawId: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.cancel', { partyIds: [me.id] })) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.cancel', level_required: 2,
      });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!isJobId(rawId)) return missingBooking(response);
    if (!cancellations.available) return unavailable(response);
    const pending = bookings.findCancellation(me.id, rawId.toLowerCase());
    if (!pending) return unavailable(response);
    const record = await pending;
    // A booking the caller is not a party to looks the same as one that does not exist.
    if (!record || ![record.clientId, record.workerId].includes(me.id)) return missingBooking(response);
    const partyIds = [record.clientId, record.workerId];
    if (!can(me, 'bookings.cancel', { ownerId: record.clientId, partyIds })) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.cancel', level_required: 2,
      });
    }

    const id = rawId.toLowerCase();
    return cancelReplay(request, response, me.id, `bookings.cancel:${id}`,
      (body) => {
        const refund = body && typeof body === 'object' && !Array.isArray(body)
          ? (body as { refund_cents?: unknown }).refund_cents : undefined;
        return typeof refund === 'number' && Number.isSafeInteger(refund) && refund > 0
          ? { run: () => cancellations.cancel(me.id, id, refund) }
          : { field: 'refund_cents' };
      },
      async (result) => {
        if (result === 'not_cancellable')
          return sendError(response, 409, result, 'This booking can no longer be cancelled.');
        if ('quote' in result)
          return sendError(response, 409, 'quote_changed', 'The cancellation amounts have changed.', { quote: result.quote });
        const fresh = await bookings.find(me.id, id);
        if (!fresh) return missingBooking(response);
        sendJson(response, 200, {
          booking: await bookings.withProofPhotos(fresh), cancellation: result.cancellation,
        } satisfies BookingCancelResponse);
      }, { requireKey: true });
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.view', { partyIds: [me.id] }, 'read')) return viewDenied(response, me);
    const pending = bookings.list(me.id);
    if (!pending) return unavailable(response);
    sendJson(response, 200, { bookings: await pending } satisfies BookingListResponse);
  }

  async function hire(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.hire', { ownerId: me.id })) return hireDenied(response, me);
    if (!isJobId(rawId)) return missing(response);
    if (!bookings.available) return unavailable(response);
    const id = rawId.toLowerCase();
    response.setHeader('Cache-Control', 'no-store');
    await mutate(
      request,
      response,
      me.id,
      `${id}:hire`,
      (body) => {
        const target = returnTo(body);
        return target ? { run: () => bookings.hire(me.id, id, target) } : { field: 'return_to' };
      },
      async (result, replayed) => {
        if (result === 'not_found') return missing(response);
        if (result === 'forbidden')
          return sendError(response, 403, result, 'This application belongs to another client.');
        if (result === 'blocked') return sendError(response, 409, result, 'A block prevents this interaction.');
        if (result === 'invalid_state')
          return sendError(response, 409, result, 'This application can no longer be hired.');
        if (result === 'payment_provider_unavailable')
          return sendError(response, 502, result, 'Checkout is temporarily unavailable.');
        if (result === 'phone_required' || result === 'worker_phone_required') return sendPhoneRefusal(response, result);
        if (result === 'email_unverified' || result === 'worker_email_unverified') return sendEmailRefusal(response, result);
        if (replayed) {
          const current = await bookings.payableBooking(me.id, result.booking.id, true);
          if (current === 'phone_required' || current === 'worker_phone_required') return sendPhoneRefusal(response, current);
          if (current === 'email_unverified' || current === 'worker_email_unverified') return sendEmailRefusal(response, current);
          if (typeof current === 'string') return sendError(response, 409, 'payment_window_closed', 'The payment window has ended.');
        }
        sendJson(response, 201, result);
      },
      { requireKey: true },
    );
  }
  async function checkout(request: IncomingMessage, response: ServerResponse, rawId: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.hire', { ownerId: me.id })) return hireDenied(response, me);
    if (!isJobId(rawId)) return sendError(response, 404, 'not_found', 'Booking not found.');
    if (!bookings.available) return unavailable(response);

    const id = rawId.toLowerCase();
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    // Check the current state before replaying a previously issued provider link.
    const booking = await bookings.payableBooking(me.id, id);
    if (booking === 'phone_required' || booking === 'worker_phone_required') return sendPhoneRefusal(response, booking);
    if (booking === 'email_unverified' || booking === 'worker_email_unverified') return sendEmailRefusal(response, booking);
    if (booking === 'not_found') return missingBooking(response);
    if (booking === 'forbidden')
      return sendError(response, 403, booking, 'Only the client can pay for this booking.');
    if (booking === 'invalid_state')
      return sendError(response, 409, booking, 'This booking is no longer awaiting payment.');
    if (booking === 'payment_window_closed')
      return sendError(response, 409, booking, 'The payment window has ended.');

    await resume(
      request,
      response,
      me.id,
      `${id}:checkout`,
      (body) => {
        const target = returnTo(body);
        return target ? { run: () => bookings.createCheckout(booking, target) } : { field: 'return_to' };
      },
      (result) => {
        if (result === 'payment_provider_unavailable')
          return sendError(response, 502, result, 'Checkout is temporarily unavailable.');
        sendJson(response, 200, result);
      },
      { requireKey: true },
    );
  }

  return { cancel, cancellationQuote, checkout, confirm, dispute, disputePhoto, find, hire, list, markDone, proofPhoto, submitReview };
}
