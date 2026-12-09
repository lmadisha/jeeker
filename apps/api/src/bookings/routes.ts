import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay } from '../mutate';
import type { BookingService } from './booking.service';

type Result = Awaited<ReturnType<BookingService['hire']>>;

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Application not found.');

export function createBookingRoutes({
  accounts,
  bookings,
}: {
  accounts: AccountService;
  bookings: BookingService;
}) {
  // A checkout failure still created a booking. Replaying that request must return the same response.
  const mutate = createMutationReplay<Result>(
    (result) => typeof result !== 'string' || result === 'payment_provider_unavailable',
  );

  async function find(request: IncomingMessage, response: ServerResponse, id: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const notFound = () => sendError(response, 404, 'not_found', 'Booking not found.');

    if (!isJobId(id)) return notFound();
    const pending = bookings.find(me.id, id.toLowerCase());
    if (!pending)
      return sendError(response, 503, 'bookings_unavailable', 'Bookings are unavailable.');

    const record = await pending;
    if (!record) return notFound();
    const { booking, clientId, workerId } = record;
    const partyIds = [clientId, workerId];
    // can() needs the record's parties, so it runs after the RLS-scoped read.
    // RLS can allow staff to read bookings. This route only serves the parties.
    if (!partyIds.includes(me.id)) return notFound();
    if (!can(me, 'bookings.view', { ownerId: clientId, partyIds })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'bookings.view',
        level_required: 2,
      });
    }
    sendJson(response, 200, { booking });
  }

  async function hire(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.hire', { ownerId: me.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'bookings.hire',
        level_required: 2,
      });
    }
    if (!isJobId(rawId)) return missing(response);
    if (!bookings.available)
      return sendError(response, 503, 'bookings_unavailable', 'Bookings are unavailable.');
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
  return { find, hire };
}
