import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  ageInYears,
  can,
  getLevel,
  MAX_NAME_LENGTH,
  MIN_AGE_YEARS,
  parseIsoDate,
  permissionsFor,
  USER_TYPES,
  type MeResponse,
  type UserType,
} from '@jeeker/shared';

import { bearerToken, type AuthAdapter } from '../adapters/auth';
import { readJson, sendError, sendJson } from '../http';
import type { UserAccount, UserRepository } from '../repositories/users';

export interface MeDeps {
  auth?: AuthAdapter;
  users?: UserRepository;
  /** Replies already sent to POST /v1/me/roles, by user and Idempotency-Key. */
  replays?: Map<string, { body: string; response: MeResponse }>;
  /** Clock in ms, so tests can pin today's date. */
  now?: () => number;
}

function meBody(user: UserAccount): MeResponse {
  return {
    id: user.id,
    types: user.types,
    level: getLevel(user),
    admin_level: user.adminLevel,
    suspended: user.suspended,
    details_complete: user.detailsComplete,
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

const invalid = (response: ServerResponse, field: string, reason?: string) =>
  // Never echo the submitted value: names and dates of birth are personal data.
  sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field, ...(reason && { reason }) });

export async function handlePatchMe(request: IncomingMessage, response: ServerResponse, deps: MeDeps) {
  const user = await signedIn(request, response, deps);
  if (!user || !deps.users) return;

  if (!can(user, 'account.manage', { ownerId: user.id })) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'account.manage',
      level_required: 1,
    });
  }

  const input = ((await readJson(request)) ?? {}) as Record<string, unknown>;
  const names: string[] = [];
  for (const field of ['first_name', 'surname']) {
    const value = typeof input[field] === 'string' ? input[field].trim() : '';
    if (!value || value.length > MAX_NAME_LENGTH) return invalid(response, field);
    names.push(value);
  }
  const born = parseIsoDate(input.date_of_birth);
  const today = new Date((deps.now ?? Date.now)());
  if (!born || Date.UTC(born.year, born.month - 1, born.day) > today.getTime()) return invalid(response, 'date_of_birth');
  if (ageInYears(born, today) < MIN_AGE_YEARS) return invalid(response, 'date_of_birth', 'under_minimum_age');

  const [firstName, surname] = names as [string, string];
  const dateOfBirth = input.date_of_birth as string;
  const key = request.headers['idempotency-key'];
  const replayId = typeof key === 'string' && deps.replays ? `${user.id}:details:${key}` : null;
  // Hashed so the replay store never holds a date of birth in the clear.
  const body = createHash('sha256').update(JSON.stringify([firstName, surname, dateOfBirth])).digest('hex');
  const earlier = replayId ? deps.replays?.get(replayId) : undefined;
  if (earlier) {
    if (earlier.body !== body) {
      return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    }
    return sendJson(response, 200, earlier.response);
  }

  const updated = await deps.users.updateDetails(user.id, { firstName, surname, dateOfBirth });
  if (!updated) return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
  const reply = meBody(updated);
  if (replayId) deps.replays?.set(replayId, { body, response: reply });
  sendJson(response, 200, reply);
}
