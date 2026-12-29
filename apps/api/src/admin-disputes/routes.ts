import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, PROFILE_PHOTO_READ_TTL_SECONDS, type AdminDisputeDetailResponse,
  type AdminDisputeQueueResponse, type DisputeResolutionRequest, type DisputeResolutionResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { disputePhotoPrefix, isBookingPhotoKey } from '../bookings/dispute-evidence';
import type { RefundDispatcher } from '../cancellations/refund-dispatcher';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { PayoutDispatcher } from '../payouts/dispatcher';
import type { AdminDisputeRepository, ResolveDisputeOutcome } from './dispute.repository';

// Account contact fields never enter the projection. Mask phone-like strings pasted into case text.
export function hidePhoneNumbers(text: string) {
  return text.replace(/(?<![0-9+])(?:\+\d(?:[ ().-]*\d){7,14}|\(?\d{3}\)?(?:[ .-]*\d){7})(?!\d)/g, '•••');
}

function parseDecision(body: unknown): DisputeResolutionRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { decision, workerCents, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (decision === 'release' || decision === 'refund') return workerCents === undefined ? { decision } : 'workerCents';
  if (decision !== 'split') return 'decision';
  return typeof workerCents === 'number' && Number.isSafeInteger(workerCents) && workerCents >= 1
    ? { decision, workerCents } : 'workerCents';
}

export function createAdminDisputeRoute(
  accounts: AccountService, disputes?: AdminDisputeRepository, storage?: StorageAdapter,
  dispatchers: { refunds?: RefundDispatcher; payouts?: PayoutDispatcher } = {},
) {
  const replay = createMutationReplay<ResolveDisputeOutcome>((result) => typeof result !== 'string');
  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    if (!can(me, 'admin.disputes.resolve', {})) return forbidden();

    const match = path.match(/^\/v1\/admin\/disputes(?:\/([^/]+)(\/resolve)?)?$/);
    const missing = () => sendError(response, 404, 'not_found', 'Dispute not found.');
    if (!match) return missing();
    const [, rawId, resolve] = match;
    if (rawId && !isJobId(rawId)) return missing();
    const method = resolve ? 'POST' : 'GET';
    if (request.method !== method) {
      response.setHeader('Allow', method);
      return sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
    }
    if (!disputes) return sendError(response, 503, 'disputes_unavailable', 'Dispute review is unavailable.');

    if (!rawId) {
      const items = await disputes.list(me.id);
      if (items === 'forbidden') return forbidden();
      const queue = items.map((item) => ({ ...item, title: hidePhoneNumbers(item.title) }));
      return sendJson(response, 200, { disputes: queue } satisfies AdminDisputeQueueResponse);
    }

    const id = rawId.toLowerCase();
    if (!resolve) {
      const result = await disputes.detail(me.id, id);
      if (result === 'not_found') return missing();
      if (result === 'forbidden') return forbidden();
      const { evidenceKeys, proofKeys, raisedBy, ...detail } = result;
      const prefix = disputePhotoPrefix(raisedBy, detail.booking.id);
      // The DB accepts evidence strings from parties. Never sign a key outside this dispute's uploads.
      const keys = [
        ...evidenceKeys.filter((key) => isBookingPhotoKey(key, prefix)),
        ...proofKeys.filter((key) => isBookingPhotoKey(key, `bookings/${detail.booking.id}/proof/`)),
      ];
      if (keys.length && !storage) return sendError(response, 503, 'storage_unavailable', 'Evidence storage is unavailable.');
      const evidence = await Promise.all(keys.map(async (key) => ({
        url: await storage!.signedReadUrl(key, PROFILE_PHOTO_READ_TTL_SECONDS),
      })));
      return sendJson(response, 200, { dispute: {
        ...detail, evidence, reason: hidePhoneNumbers(detail.reason),
        booking: { ...detail.booking, title: hidePhoneNumbers(detail.booking.title) },
        messages: detail.messages.map((message) => ({ ...message, body: hidePhoneNumbers(message.body) })),
      } } satisfies AdminDisputeDetailResponse);
    }

    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    return replay(request, response, me.id, `dispute.resolve:${id}`, (body) => {
      const input = parseDecision(body);
      if (typeof input === 'string') return { field: input };
      return { run: async () => {
        const outcome = await disputes.resolve(me.id, id, input);
        if (typeof outcome !== 'string' && !outcome.replayed) {
          // The transaction has committed. Pending rows are also recovered by the existing sweeps.
          if (outcome.resolution.clientRefundCents > 0) await dispatchers.refunds?.dispatch(outcome.bookingId);
          if (outcome.resolution.workerPayoutCents > 0) await dispatchers.payouts?.dispatch(outcome.bookingId);
        }
        return outcome;
      } };
    }, (result) => {
      if (result === 'not_found') return missing();
      if (result === 'forbidden') return forbidden();
      if (result === 'bad_amount') return invalid(response, 'workerCents');
      if (result === 'already_resolved') return sendError(response, 409, result, 'This dispute was already resolved.');
      if (result === 'invalid_state') return sendError(response, 409, result, 'This booking is no longer disputed.');
      if (result.replayed) response.setHeader('Idempotency-Replayed', 'true');
      return sendJson(response, 200, { resolution: result.resolution } satisfies DisputeResolutionResponse);
    }, { requireKey: true });
  };
}
