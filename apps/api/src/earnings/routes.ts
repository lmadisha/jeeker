import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendDenied, sendError, sendJson } from '../http';
import { toEarnings } from './earnings';
import type { EarningsRepository } from './earnings.repository';

/** GET /v1/me/earnings. A worker reads only their own bookings' ledger rows. Read-only, so no Idempotency-Key. */
export function createEarningsRoute(accounts: AccountService, earnings?: EarningsRepository) {
  return async function earningsRoute(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendError(response, 405, 'method_not_allowed', 'Use GET to read earnings.');
    }
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.view', { ownerId: me.id }, 'read') || !me.types.includes('worker')) {
      return sendDenied(response, me, 'Your account may not do this.', { permission: 'bookings.view', level_required: 2 });
    }
    if (!earnings) return sendError(response, 503, 'earnings_unavailable', 'Earnings are unavailable.');
    sendJson(response, 200, toEarnings(await earnings.forWorker(me.id)));
  };
}
