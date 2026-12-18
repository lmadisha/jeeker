import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  ageInYears,
  can,
  E164_PATTERN,
  getLevel,
  isRequiredNotice,
  MAX_NAME_LENGTH,
  MIN_AGE_YEARS,
  normaliseEmail,
  NOTIFICATION_KINDS,
  parseIsoDate,
  PIN_LENGTH,
  permissionsFor,
  PROFILE_PHOTO_READ_TTL_SECONDS,
  USER_TYPES,
  type AccountResponse,
  type MeResponse,
  type NotificationKind,
  type SettingsPatch,
  type UserType,
} from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import { bearerToken } from '../adapters/auth';
import type { StorageAdapter } from '../adapters/storage';
import { readJson, sendError, sendJson, sendRateLimited } from '../http';
import { createMutationReplay, mutationKey } from '../mutate';
import { EmailDeliveryError } from '../email/codes';
import type { AccountService } from './account.service';
import type { UserAccount, UserDetails } from './user.repository';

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
  const replaySecret = randomBytes(32);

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
    const fingerprint = createHmac('sha256', replaySecret).update(JSON.stringify(body)).digest('hex');
    const prior = replayKey && replays.get(replayKey);
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        return sendError(response, 409, 'idempotency_conflict', 'This Idempotency-Key was used for a different request.');
      }
      if (!isPin) {
        const user = await service.authenticate((prior.body as { token: string }).token);
        if (!user || user === 'unavailable') return sendError(response, 401, 'invalid_pin', 'Request a new PIN.');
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
        return sendRateLimited(response, tooSoon.retryAfterSeconds, 'Wait before asking for another PIN.');
      }
      return succeed(202);
    }

    const session = await service.signIn(phone, body.pin as string);
    if (session === 'invalid_pin') return sendError(response, 401, 'invalid_pin', 'That PIN is not right.');
    if ('retryAfterSeconds' in session) {
      return sendRateLimited(response, session.retryAfterSeconds, 'Too many wrong PINs. Ask for a new PIN.', 'new_pin_required');
    }
    succeed(200, { token: session.token });
  };
}

export interface MeDeps {
  service: AccountService;
  /** Replies already sent to POST /v1/me/roles, by user and Idempotency-Key. */
  replays?: Map<string, { body: string; response: AccountResponse }>;
  storage?: StorageAdapter;
  policyUrls?: MeResponse['policy_urls'];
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
  sendJson(response, 200, await fullMeBody(user, deps));
}

async function fullMeBody(user: UserAccount, deps: MeDeps): Promise<MeResponse> {
  // /v1/me is the app's first call: a storage fault must cost the photo, not the sign-in.
  const photoUrl = user.photoPath && deps.storage
    ? await deps.storage.signedReadUrl(user.photoPath, PROFILE_PHOTO_READ_TTL_SECONDS).catch(() => null)
    : null;
  const { email, emailVerified } = await deps.service.readEmail(user.id);
  const body: MeResponse = {
    ...meBody(user), first_name: user.firstName ?? null, photo_url: photoUrl, email, email_verified: emailVerified,
  };
  if (can(user, 'account.manage', { ownerId: user.id })) {
    body.settings = settingsBody(await deps.service.readSettings(user.id));
    if (deps.policyUrls && Object.keys(deps.policyUrls).length) body.policy_urls = deps.policyUrls;
  }
  return body;
}

type EmailResult = MeResponse | 'email_unavailable' | 'email_taken' | 'invalid_pin' | false | { retryAfterSeconds: number };

export function createEmailRoutes(deps: MeDeps) {
  const replaySecret = randomBytes(32);
  const mutate = createMutationReplay<EmailResult>(
    (result) => typeof result === 'object' && !('retryAfterSeconds' in result),
  );
  const pending = new Map<string, Promise<EmailResult>>();

  // Different keys may be submitted concurrently. Count attempts and change addresses in actor order.
  async function inOrder(id: string, work: () => Promise<EmailResult>) {
    const earlier = pending.get(id);
    const next = earlier ? earlier.catch(() => {}).then(work) : work();
    pending.set(id, next);
    try {
      return await next;
    } finally {
      if (pending.get(id) === next) pending.delete(id);
    }
  }
  return async (request: IncomingMessage, response: ServerResponse, verify: boolean) => {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', 'Use POST for this request.');
    }
    const user = await signedIn(request, response, deps);
    if (!user) return;
    if (!can(user, 'account.manage', { ownerId: user.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'account.manage', level_required: 1,
      });
    }
    if (!deps.service.emailAvailable) {
      return sendError(response, 503, 'email_unavailable', 'Email verification is unavailable.');
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    const input = await readJson(request);
    const field = verify ? 'pin' : 'email';
    const value = object(input) ? input[field] : null;
    const email = verify ? null : normaliseEmail(value);
    const pin = verify && typeof value === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(value) ? value : null;
    if (!email && !verify) return invalid(response, field);
    if (!pin && verify) return sendError(response, 401, 'invalid_pin', 'That PIN is not right.');

    response.setHeader('Cache-Control', 'no-store');
    return mutate(request, response, user.id, `me.email.${field}`, () => ({
      run: () => inOrder(user.id, async () => {
        try {
          const result = email
            ? await deps.service.saveEmail(user.id, email)
            : await deps.service.verifyEmail(user.id, pin!);
          return result === true ? fullMeBody(user, deps) : result;
        } catch (error) {
          if (error instanceof EmailDeliveryError) return 'email_unavailable';
          throw error;
        }
      }),
    }), (result) => {
      if (result === 'email_unavailable') return sendError(response, 503, result, 'Email verification is unavailable.');
      if (result === 'email_taken') return sendError(response, 409, result, 'That address is already in use.');
      if (result === 'invalid_pin') return sendError(response, 401, result, 'That PIN is not right.');
      if (!result) return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
      if ('retryAfterSeconds' in result) {
        return sendRateLimited(response, result.retryAfterSeconds,
          verify ? 'Too many wrong PINs. Ask for a new PIN.' : 'Wait before asking for another PIN.',
          verify ? 'new_pin_required' : undefined);
      }
      sendJson(response, 200, result);
    }, { body: email ?? createHmac('sha256', replaySecret).update(pin!).digest('hex') });
  };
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

export const mePatchReplay = () => createMutationReplay<AccountResponse | 'dob_locked' | null>(
  (result) => result !== null && result !== 'dob_locked',
);

export async function handlePatchMe(
  request: IncomingMessage, response: ServerResponse, deps: MeDeps & { patchReplay: ReturnType<typeof mePatchReplay> },
) {
  const user = await signedIn(request, response, deps);
  if (!user) return;

  if (!can(user, 'account.manage', { ownerId: user.id })) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'account.manage',
      level_required: 1,
    });
  }

  const input = ((await readJson(request)) ?? {}) as Record<string, unknown>;
  let settings: SettingsPatch | undefined;
  if (Object.hasOwn(input, 'settings')) {
    const parsed = parseSettings(input.settings);
    if (typeof parsed === 'string') return invalid(response, parsed);
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    settings = parsed;
  }

  let details: UserDetails | undefined;
  if (!settings || ['first_name', 'surname', 'date_of_birth'].some((field) => Object.hasOwn(input, field))) {
    const firstName = typeof input.first_name === 'string' ? input.first_name.trim() : '';
    const surname = typeof input.surname === 'string' ? input.surname.trim() : '';
    if (!firstName || firstName.length > MAX_NAME_LENGTH) return invalid(response, 'first_name');
    if (!surname || surname.length > MAX_NAME_LENGTH) return invalid(response, 'surname');
    const born = parseIsoDate(input.date_of_birth);
    const today = new Date((deps.now ?? Date.now)());
    if (!born || Date.UTC(born.year, born.month - 1, born.day) > today.getTime()) return invalid(response, 'date_of_birth');
    if (ageInYears(born, today) < MIN_AGE_YEARS) return invalid(response, 'date_of_birth', 'under_minimum_age');
    details = { firstName, surname, dateOfBirth: input.date_of_birth as string };
  }

  async function save(account: UserAccount) {
    if (details) {
      const updated = await deps.service.updateDetails(account.id, details, settings);
      if (!updated || updated === 'dob_locked') return updated;
      return { ...meBody(updated), ...(settings && { settings: settingsBody(updated.settings ?? {}) }) };
    }
    const saved = await deps.service.updateSettings(account.id, settings!);
    return { ...meBody(account), settings: settingsBody(saved) };
  }

  // The replay helper hashes the canonical body, keeping personal details out of memory.
  return deps.patchReplay(request, response, user.id, 'me.patch', () => ({ run: () => save(user) }), (updated) => {
    if (updated === 'dob_locked') return invalid(response, 'date_of_birth', 'locked');
    if (!updated) return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
    sendJson(response, 200, updated);
  }, { body: { details, settings } });
}

function settingsBody(settings: SettingsPatch) {
  return {
    language: settings.language ?? messages.settings.defaultLanguage,
    notifications: Object.fromEntries(
      NOTIFICATION_KINDS.map((kind) => [kind, isRequiredNotice(kind) || (settings.notifications?.[kind] ?? true)]),
    ) as Record<NotificationKind, boolean>,
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSettings(value: unknown): SettingsPatch | string {
  if (!object(value) || Object.keys(value).some((key) => key !== 'language' && key !== 'notifications')) return 'settings';

  const settings: SettingsPatch = {};
  if (Object.hasOwn(value, 'language')) {
    const language = Object.keys(messages.settings.languages).find((language) => language === value.language);
    if (!language) return 'settings.language';
    settings.language = language;
  }
  if (Object.hasOwn(value, 'notifications')) {
    const choices = value.notifications;
    if (!object(choices) || Object.entries(choices).some(([key, enabled]) => {
      const kind = NOTIFICATION_KINDS.find((candidate) => candidate === key);
      return !kind || typeof enabled !== 'boolean' || (isRequiredNotice(kind) && !enabled);
    })) return 'settings.notifications';
    settings.notifications = {};
    for (const kind of NOTIFICATION_KINDS) {
      if (Object.hasOwn(choices, kind)) settings.notifications[kind] = choices[kind] as boolean;
    }
  }
  return settings.language || Object.keys(settings.notifications ?? {}).length ? settings : 'settings';
}
