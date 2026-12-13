import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, SUPPORT_CATEGORIES, validSupportMessage } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { readJson, sendError, sendJson } from '../http';
import { invalid, mutationKey } from '../mutate';
import type { SupportRequestRepository } from './support-request.repository';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createSupportRequestRoutes(accounts: AccountService, repository?: SupportRequestRepository) {
  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const staff = path.startsWith('/v1/admin/');
    const mine = path === '/v1/support-requests/mine';
    const permission = staff ? 'support.requests.manage' : mine ? 'support.requests.read' : 'support.requests.create';
    const conflict = () => sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your account may not do this.');
    if (!can(me, permission, staff ? {} : { ownerId: me.id })) return forbidden();

    const match = staff ? path.match(/^\/v1\/admin\/support-requests(?:\/([^/]+)\/close)?$/) : undefined;
    const missing = () => sendError(response, 404, 'not_found', 'Support request or booking not found.');
    if (staff && !match) return missing();
    const id = match?.[1];
    const expected = mine || (staff && !id) ? 'GET' : 'POST';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!repository) return sendError(response, 503, 'service_unavailable', 'Support requests are unavailable.');

    if (expected === 'GET') {
      const requests = mine ? await repository.listMine(me.id) : await repository.listForStaff(me.id);
      return sendJson(response, 200, { requests });
    }
    const key = mutationKey(request);
    if (!key) return invalid(response, 'idempotency_key');
    if (id) {
      if (!uuid.test(id)) return missing();
      const body = await readJson(request, 16 * 1024, {});
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) return invalid(response, 'body');
      const closed = await repository.close(me.id, id.toLowerCase(), key);
      if (closed === 'forbidden') return forbidden();
      if (closed === 'not_found') return missing();
      if (closed === 'idempotency_conflict') return conflict();
      if (closed.replayed) response.setHeader('Idempotency-Replayed', 'true');
      return sendJson(response, 200, { request: closed.request });
    }

    const body = await readJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid(response, 'body');
    const { category, message, bookingId, ...extra } = body as Record<string, unknown>;
    if (Object.keys(extra).length) return invalid(response, 'body');
    const selected = SUPPORT_CATEGORIES.find((item) => item === category);
    if (!selected) return invalid(response, 'category');
    if (typeof message !== 'string' || !validSupportMessage(message)) return invalid(response, 'message');
    if (bookingId !== undefined && (typeof bookingId !== 'string' || !uuid.test(bookingId))) return invalid(response, 'bookingId');

    const result = await repository.create(me.id, key, {
      category: selected, message: message.trim(), ...(bookingId && { bookingId: bookingId.toLowerCase() }),
    });
    if (result === 'not_found') return missing();
    if (result === 'idempotency_conflict') return conflict();
    if (result.replayed) response.setHeader('Idempotency-Replayed', 'true');
    return sendJson(response, 201, { request: result.request });
  };
}
