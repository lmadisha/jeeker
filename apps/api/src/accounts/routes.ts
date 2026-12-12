import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  ageInYears,
  can,
  E164_PATTERN,
  getLevel,
  MAX_NAME_LENGTH,
  MIN_AGE_YEARS,
  parseIsoDate,
  PIN_LENGTH,
  permissionsFor,
  PROFILE_PHOTO_READ_TTL_SECONDS,
  USER_TYPES,
  type AccountResponse,
  type MeResponse,
  type UserType,
} from '@jeeker/shared';

import { bearerToken } from '../adapters/auth';
import type { StorageAdapter } from '../adapters/storage';
import { readJson, sendError, sendJson } from '../http';
import type { AccountService } from './account.service';
import type { UserAccount } from './user.repository';

export interface AuthDeps {
  service: AccountService;
}

interface Stored {
  fingerprint: string;
  status: number;
  body: unknown;
}

/**
 * POST /v1/auth/pin and POST /v1/auth/session. The only routes that run with no signed-in
 * user, so no can() applies: there is no user or record to check, and docs/permissions.md
 * has no public sign-in permission. Nothing here logs a phone number, PIN or token.
 */
export function createAuthRoutes({ service }: AuthDeps) {
  // ponytail: in-memory, per process. Replace with the database when the real provider lands.
  const replays = new Map<string, Stored>();

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', `Use POST for ${path}.`);
    }
    if (!service.signInAvailable) return sendError(response, 503, 'sign_in_unavailable', 'Sign-in is unavailable.');

    const invalid = (message: string) => sendError(response, 422, 'validation_failed', message);
    const body = (await readJson(request)) as { phone?: unknown; pin?: unknown } | null | undefined;
    if (!body || typeof body !== 'object') return invalid('Send a JSON object.');
    if (typeof body.phone !== 'string' || !E164_PATTERN.test(body.phone)) {
      return invalid('phone must be in E.164 international format: + then the country code and number.');
    }
    const phone = body.phone;
    const isPin = path === '/v1/auth/pin';
    if (!isPin && !(typeof body.pin === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(body.pin))) {
      return invalid(`pin must be ${PIN_LENGTH} digits.`);
    }

    const key = request.headers['idempotency-key'];
    const replayKey = typeof key === 'string' && key ? `${path}\n${key}` : undefined;
    const fingerprint = JSON.stringify(body);
    const prior = replayKey && replays.get(replayKey);
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        return sendError(response, 409, 'idempotency_conflict', 'This Idempotency-Key was used for a different request.');
      }
      response.setHeader('Idempotency-Replayed', 'true');
      return reply(prior.status, prior.body);
    }

    function reply(status: number, result: unknown) {
      if (status === 202) response.writeHead(202).end();
      else sendJson(response, status, result);
    }
    const succeed = (status: number, result?: unknown) => {
      if (replayKey) replays.set(replayKey, { fingerprint, status, body: result });
      reply(status, result);
    };

    if (isPin) {
      const tooSoon = await service.requestPin(phone);
      if (tooSoon) {
        response.setHeader('Retry-After', String(tooSoon.retryAfterSeconds));
        return sendError(response, 429, 'pin_resend_too_soon', 'Wait before asking for another PIN.', {
          retry_after_seconds: tooSoon.retryAfterSeconds,
        });
      }
      return succeed(202);
    }

    const session = await service.signIn(phone, body.pin as string);
    if (session === 'too_many_attempts') {
      return sendError(response, 429, 'too_many_attempts', 'Too many wrong PINs. Ask for a new PIN.');
    }
    if (session === 'invalid_pin') return sendError(response, 401, 'invalid_pin', 'That PIN is not right.');
    succeed(200, { token: session.token });
  };
}

export interface MeDeps {
  service: AccountService;
  /** Replies already sent to POST /v1/me/roles, by user and Idempotency-Key. */
  replays?: Map<string, { body: string; response: AccountResponse }>;
  storage?: StorageAdapter;
  /** Clock in ms, so tests can pin today's date. */
  now?: () => number;
}

function meBody(user: UserAccount): AccountResponse {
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

/**
 * The signed-in account, or null after sending 401, 503 or 403 `account_suspended`. A suspended
 * account is refused here for every route; only GET /v1/me and removing a push device pass `allowSuspended`.
 */
export async function signedIn(
  request: IncomingMessage, response: ServerResponse, { service }: MeDeps, allowSuspended = false,
) {
  // No adapter configured (production before #61): every authenticated route is a 401.
  const user = await service.authenticate(bearerToken(request.headers.authorization));
  if (user === 'unavailable') return void sendError(response, 503, 'users_unavailable', 'Accounts are unavailable.');
  if (!user) return void sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
  if (user.suspended && !allowSuspended) {
    return void sendError(response, 403, 'account_suspended', 'Your account is suspended.');
  }
  return user;
}

export async function handleGetMe(request: IncomingMessage, response: ServerResponse, deps: MeDeps) {
  const user = await signedIn(request, response, deps, true);
  if (!user) return;

  // docs/api.md: any signed-in user. account.manage (read) covers app users, admin-only accounts and users with no type yet.
  if (!can(user, 'account.manage', { ownerId: user.id }, 'read')) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'account.manage',
      level_required: 1,
    });
  }
  response.setHeader('Cache-Control', 'no-store');
  // /v1/me is the app's first call: a storage fault must cost the photo, not the sign-in.
  const photoUrl = user.photoPath && deps.storage
    ? await deps.storage.signedReadUrl(user.photoPath, PROFILE_PHOTO_READ_TTL_SECONDS).catch(() => null)
    : null;
  const body: MeResponse = { ...meBody(user), first_name: user.firstName ?? null, photo_url: photoUrl };
  sendJson(response, 200, body);
}

export async function handlePostRoles(request: IncomingMessage, response: ServerResponse, deps: MeDeps) {
  const user = await signedIn(request, response, deps);
  if (!user) return;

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

  const updated = await deps.service.setRoles(user.id, chosen);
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
  if (!user) return;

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

  const updated = await deps.service.updateDetails(user.id, { firstName, surname, dateOfBirth });
  if (updated === 'dob_locked') return invalid(response, 'date_of_birth', 'locked');
  if (!updated) return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
  const reply = meBody(updated);
  if (replayId) deps.replays?.set(replayId, { body, response: reply });
  sendJson(response, 200, reply);
}
