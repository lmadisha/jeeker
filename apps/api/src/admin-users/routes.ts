import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can,
  E164_PATTERN,
  SUSPEND_REASON_MAX_LENGTH,
  USER_SEARCH_MIN_CHARS,
  type AdminSuspendRequest,
  type AdminSuspendResponse,
  type AdminUserResponse,
  type AdminUserSearchResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid } from '../mutate';
import type { AdminUserRepository, SuspendOutcome } from './user-admin.repository';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function parseSuspend(body: unknown): AdminSuspendRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { suspend, reason, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (typeof suspend !== 'boolean') return 'suspend';
  if (reason === undefined) return { suspend };
  const text = typeof reason === 'string' ? reason.trim() : '';
  return text && [...text].length <= SUSPEND_REASON_MAX_LENGTH ? { suspend, reason: text } : 'reason';
}

/** A-07: search and read users (admin.users.view), suspend or restore one (admin.users.suspend). */
export function createAdminUserRoute(accounts: AccountService, repository?: AdminUserRepository) {
  const replay = createMutationReplay<{ outcome: SuspendOutcome; suspend: boolean }>(
    ({ outcome }) => outcome === 'ok',
  );

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const match = path.match(/^\/v1\/admin\/users(?:\/([^/]+)(\/suspend)?)?$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const [, target, suspending] = match;
    const permission = suspending ? 'admin.users.suspend' : 'admin.users.view';
    if (!can(me, permission, {}))
      return sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    const expected = suspending ? 'POST' : 'GET';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!repository)
      return sendError(response, 503, 'users_unavailable', 'User search is unavailable.');

    const missing = () => sendError(response, 404, 'not_found', 'User not found.');
    if (!target) {
      const q = (new URL(request.url ?? '/', 'http://localhost').searchParams.get('q') ?? '').trim();
      const isPhone = E164_PATTERN.test(q);
      if (!isPhone && [...q].length < USER_SEARCH_MIN_CHARS) return invalid(response, 'q');
      const users = await repository.search(me.id, isPhone ? { phone: q } : { prefix: q });
      const body: AdminUserSearchResponse = { users };
      return sendJson(response, 200, body);
    }
    if (!uuid.test(target)) return missing();
    if (!suspending) {
      const user = await repository.get(me.id, target);
      if (!user) return missing();
      const body: AdminUserResponse = { user };
      return sendJson(response, 200, body);
    }

    return replay(
      request,
      response,
      me.id,
      `admin.suspend:${target}`,
      (body) => {
        const input = parseSuspend(body);
        if (typeof input === 'string') return { field: input };
        return {
          run: async () => ({
            outcome: await repository.setSuspended(me.id, target, input.suspend, input.reason),
            suspend: input.suspend,
          }),
        };
      },
      ({ outcome, suspend }) => {
        if (outcome === 'not_found') return missing();
        if (outcome === 'invalid') return invalid(response, 'suspend');
        if (outcome !== 'ok') {
          return sendError(
            response,
            403,
            'forbidden',
            outcome === 'own_row'
              ? 'You cannot suspend or restore your own account.'
              : outcome === 'staff_target'
                ? 'Only a super admin can suspend or restore a staff account.'
                : 'Your staff account may not do this.',
          );
        }
        const body: AdminSuspendResponse = { user: { id: target, suspended: suspend } };
        return sendJson(response, 200, body);
      },
      { requireKey: true },
    );
  };
}
