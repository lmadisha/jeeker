import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, type BookingDetailResponse, type BookingListResponse } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay } from '../mutate';
import type { BookingService } from './booking.service';

type Result = Awaited<ReturnType<BookingService['hire' | 'resumeCheckout']>>;

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Application not found.');

const unavailable = (response: ServerResponse) =>
  sendError(response, 503, 'bookings_unavailable', 'Bookings are unavailable.');

const hireDenied = (response: ServerResponse) =>
  sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
    permission: 'bookings.hire',
    level_required: 2,
  });

const viewDenied = (response: ServerResponse) =>
  sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
    permission: 'bookings.view',
    level_required: 2,
  });

export function createBookingRoutes({
  accounts,
  bookings,
}: {
  accounts: AccountService;
  bookings: BookingService;
}) {
  // A hire can commit before checkout fails, so replay provider failures as well as successes.
  const mutate = createMutationReplay<Result>(
    (result) => typeof result !== 'string' || result === 'payment_provider_unavailable',
  );
  // Resume commits nothing, so a provider failure must stay retryable with the same key.
  const resume = createMutationReplay<Result>((result) => typeof result !== 'string');

  async function find(request: IncomingMessage, response: ServerResponse, id: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const notFound = () => sendError(response, 404, 'not_found', 'Booking not found.');

    if (!isJobId(id)) return notFound();
    const pending = bookings.find(me.id, id.toLowerCase());
    if (!pending) return unavailable(response);

    const record = await pending;
    if (!record) return notFound();
    const { booking, clientId, workerId } = record;
    const partyIds = [clientId, workerId];
    // can() needs the record's parties, so it runs after the RLS-scoped read.
    // RLS can allow staff to read bookings. This route only serves the parties.
    if (!partyIds.includes(me.id)) return notFound();
    if (!can(me, 'bookings.view', { ownerId: clientId, partyIds }, 'read'))
      return viewDenied(response);
    sendJson(response, 200, { booking } satisfies BookingDetailResponse);
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.view', { partyIds: [me.id] }, 'read')) return viewDenied(response);
    const pending = bookings.list(me.id);
    if (!pending) return unavailable(response);
    sendJson(response, 200, { bookings: await pending } satisfies BookingListResponse);
  }

  async function hire(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.hire', { ownerId: me.id })) return hireDenied(response);
    if (!isJobId(rawId)) return missing(response);
    if (!bookings.available) return unavailable(response);
    const id = rawId.toLowerCase();
    response.setHeader('Cache-Control', 'no-store');
    await mutate(
      request,
      response,
      me.id,
      `${id}:hire`,
      () => ({ run: () => bookings.hire(me.id, id) }),
      (result) => {
        if (result === 'not_found') return missing(response);
        if (result === 'forbidden')
          return sendError(response, 403, result, 'This application belongs to another client.');
        if (result === 'invalid_state')
          return sendError(response, 409, result, 'This application can no longer be hired.');
        if (result === 'payment_provider_unavailable')
          return sendError(response, 502, result, 'Checkout is temporarily unavailable.');
        sendJson(response, 201, result);
      },
      { requireKey: true },
    );
  }
  async function checkout(request: IncomingMessage, response: ServerResponse, rawId: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.hire', { ownerId: me.id })) return hireDenied(response);
    if (!isJobId(rawId)) return sendError(response, 404, 'not_found', 'Booking not found.');
    if (!bookings.available) return unavailable(response);

    const id = rawId.toLowerCase();
    await resume(
      request,
      response,
      me.id,
      `${id}:checkout`,
      () => ({ run: () => bookings.resumeCheckout(me.id, id) }),
      (result) => {
        if (result === 'not_found') return sendError(response, 404, result, 'Booking not found.');
        if (result === 'forbidden')
          return sendError(response, 403, result, 'Only the client can pay for this booking.');
        if (result === 'invalid_state')
          return sendError(response, 409, result, 'This booking is no longer awaiting payment.');
        if (result === 'payment_provider_unavailable')
          return sendError(response, 502, result, 'Checkout is temporarily unavailable.');
        sendJson(response, 200, result);
      },
      { requireKey: true },
    );
  }

  return { checkout, find, hire, list };
}
