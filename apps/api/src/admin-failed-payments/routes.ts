import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, FAILED_PAYMENT_KINDS, type FailedPaymentKind, type FailedPaymentsResponse, type RetryFailedPaymentResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { hidePhoneNumbers } from '../admin-disputes/routes';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { FailedPaymentRepository, RetryPaymentOutcome } from './failed-payment.repository';

/** A-11. A retry only queues the payment: the sweeps send it, with the same amount and key. */
export function createAdminFailedPaymentRoute(accounts: AccountService, payments?: FailedPaymentRepository) {
  const replay = createMutationReplay<RetryPaymentOutcome>((result) => result === 'queued');
  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    const missing = () => sendError(response, 404, 'not_found', 'Payment not found.');
    const match = path.match(/^\/v1\/admin\/failed-payments(?:\/([^/]+)\/([^/]+)\/retry)?$/);
    if (!match) return missing();
    const [, kind, rawId] = match;
    if (!can(me, kind ? 'admin.payments.retry' : 'admin.ledger.view', {})) return forbidden();
    const method = kind ? 'POST' : 'GET';
    if (request.method !== method) {
      response.setHeader('Allow', method);
      return sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
    }
    if (!payments) return sendError(response, 503, 'failed_payments_unavailable', 'Failed payments are unavailable.');

    if (!kind) {
      const items = await payments.list(me.id);
      if (items === 'forbidden') return forbidden();
      const list = items.map((item) => ({ ...item, jobTitle: item.jobTitle && hidePhoneNumbers(item.jobTitle) }));
      return sendJson(response, 200, { payments: list } satisfies FailedPaymentsResponse);
    }

    if (!FAILED_PAYMENT_KINDS.includes(kind as FailedPaymentKind) || !isJobId(rawId!)) return missing();
    const id = rawId!.toLowerCase();
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    // No fields: a body is ignored.
    return replay(request, response, me.id, `payment.retry:${kind}:${id}`,
      () => ({ run: () => payments.retry(me.id, kind as FailedPaymentKind, id) }),
      (result) => {
        if (result === 'not_found') return missing();
        if (result === 'forbidden') return forbidden();
        if (result === 'not_failed') return sendError(response, 409, result, 'This payment is no longer failed.');
        return sendJson(response, 200, { queued: true } satisfies RetryFailedPaymentResponse);
      }, { requireKey: true, body: null });
  };
}
