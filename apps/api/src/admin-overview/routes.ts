import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, type AdminOverviewResponse } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { FailedPaymentRepository } from '../admin-failed-payments/failed-payment.repository';
import { sendError, sendJson } from '../http';
import type { ReconciliationRepository } from '../reconciliation/reconciliation.repository';
import type { AdminOverviewRepository } from './overview.repository';

export function createAdminOverviewRoute(
  accounts: AccountService,
  overview?: AdminOverviewRepository,
  reconciliation?: ReconciliationRepository,
  failedPayments?: FailedPaymentRepository,
) {
  return async function adminOverview(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'admin.cases.view', {})) {
      return sendError(response, 403, 'forbidden', 'This console is for Jeeker staff only.');
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendError(response, 405, 'method_not_allowed', 'Use GET for this endpoint.');
    }
    if (!overview) return sendError(response, 503, 'admin_overview_unavailable', 'The admin overview is unavailable.');

    const body: AdminOverviewResponse = { queues: await overview.countQueues(me.id) };
    if (reconciliation && can(me, 'admin.ledger.view', {})) {
      body.paymentAlerts = await reconciliation.latestAlert(me.id);
    }
    if (failedPayments && can(me, 'admin.ledger.view', {})) {
      const list = await failedPayments.list(me.id);
      if (list !== 'forbidden') body.failedPayments = list.length;
    }
    sendJson(response, 200, body);
  };
}
