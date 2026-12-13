import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, type PaymentReceiptResponse, type PaymentsResponse } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendDenied, sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import type { PaymentRepository } from './payment.repository';

/** GET /v1/me/payments and GET /v1/me/payments/{id}/receipt (C-10). A client reads only their own. */
export function createPaymentRoutes(accounts: AccountService, payments?: PaymentRepository) {
  return async function paymentRoute(request: IncomingMessage, response: ServerResponse, rawId?: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'bookings.view', { ownerId: me.id }, 'read')) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.view',
        level_required: 2,
      });
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendError(response, 405, 'method_not_allowed', 'Use GET for this endpoint.');
    }
    if (!me.types.includes('client')) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'bookings.view',
        level_required: 2,
      });
    }
    if (!payments) return sendError(response, 503, 'payments_unavailable', 'Payments are unavailable.');
    if (rawId === undefined) {
      return sendJson(response, 200, { payments: await payments.list(me.id) } satisfies PaymentsResponse);
    }
    const receipt = isJobId(rawId) ? await payments.receipt(me.id, rawId.toLowerCase()) : null;
    if (!receipt) return sendError(response, 404, 'not_found', 'Receipt not found.');
    sendJson(response, 200, { receipt } satisfies PaymentReceiptResponse);
  };
}
