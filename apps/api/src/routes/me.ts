import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, getLevel, permissionsFor, USER_TYPES, type MeResponse, type UserType } from '@jeeker/shared';

import { bearerToken, type AuthAdapter } from '../adapters/auth';
import { readJson, sendError, sendJson } from '../http';
import type { UserAccount, UserRepository } from '../repositories/users';

export interface MeDeps {
  auth?: AuthAdapter;
  users?: UserRepository;
  /** Replies already sent to POST /v1/me/roles, by user and Idempotency-Key. */
  replays?: Map<string, { body: string; response: MeResponse }>;
}

function meBody(user: UserAccount): MeResponse {
  return {
    id: user.id,
    types: user.types,
    level: getLevel(user),
    admin_level: user.adminLevel,
    suspended: user.suspended,
    permissions: permissionsFor(user),
  };
}

/** The signed-in account, or null after sending 401 or 503. */
async function signedIn(request: IncomingMessage, response: ServerResponse, { auth, users }: MeDeps) {
  const unauthenticated = () => sendError(response, 401, 'unauthenticated', 'Sign in to continue.');

  // No adapter configured (production before #61): every authenticated route is a 401.
  const token = bearerToken(request.headers.authorization);
  const userId = auth && token ? await auth.authenticate(token) : null;
  if (!userId) return void unauthenticated();

  if (!users) return void sendError(response, 503, 'users_unavailable', 'Accounts are unavailable.');
  const user = await users.findById(userId);
  if (!user) return void unauthenticated();
  return user;
}

export async function handleGetMe(request: IncomingMessage, response: ServerResponse, deps: MeDeps) {
  const user = await signedIn(request, response, deps);
  if (!user) return;

  // docs/api.md: any signed-in user. account.manage (read) covers app users, admin-only accounts and users with no type yet.
  if (!can(user, 'account.manage', { ownerId: user.id }, 'read')) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'account.manage',
      level_required: 1,
    });
  }
  sendJson(response, 200, meBody(user));
}

export async function handlePostRoles(request: IncomingMessage, response: ServerResponse, deps: MeDeps) {
  const user = await signedIn(request, response, deps);
  if (!user || !deps.users) return;

  if (!can(user, 'roles.switch', { ownerId: user.id })) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'roles.switch',
      level_required: 1,
    });
  }

  const input = (await readJson(request)) as { types?: unknown } | undefined;
  const types = input?.types;
  if (
    !Array.isArray(types) ||
    types.length === 0 ||
    !types.every((t): t is UserType => USER_TYPES.includes(t as UserType))
  ) {
    return sendError(response, 422, 'validation_failed', 'Choose client, worker or both.', { field: 'types' });
  }
  const chosen = USER_TYPES.filter((t) => types.includes(t));

  const key = request.headers['idempotency-key'];
  const replayId = typeof key === 'string' && deps.replays ? `${user.id}:${key}` : null;
  const body = chosen.join(',');
  const earlier = replayId ? deps.replays?.get(replayId) : undefined;
  if (earlier) {
    if (earlier.body !== body) {
      return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    }
    return sendJson(response, 200, earlier.response);
  }

  const updated = await deps.users.updateTypes(user.id, chosen);
  if (!updated) return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
  const reply = meBody(updated);
  if (replayId) deps.replays?.set(replayId, { body, response: reply });
  sendJson(response, 200, reply);
}
