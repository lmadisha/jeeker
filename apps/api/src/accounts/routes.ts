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
  type PhoneChannel,
  type SettingsPatch,
  type UserType,
} from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import { bearerToken } from '../adapters/auth';
import type { StorageAdapter } from '../adapters/storage';
import { clientAddress, readJson, sendError, sendJson, sendRateLimited } from '../http';
import { createMutationReplay, mutationKey } from '../mutate';
import { EmailDeliveryError } from '../email/codes';
import type { AccountService, CodeWait } from './account.service';
import type { UserAccount, UserDetails } from './user.repository';
import { CODE_WINDOW_MS } from './verification-code';

export interface AuthDeps {
  service: AccountService;
  /** The header this deployment's proxy sets to the visitor's address. Unset: the socket address. */
  clientIpHeader?: string;
  now?: () => number;
}

/** A visitor can request a challenge and exchange a correct code for a session. */
export function createAuthRoutes({ service, clientIpHeader, now }: AuthDeps) {
  type Result = Awaited<ReturnType<AccountService['signIn']>> | CodeWait | 'sign_in_unavailable' | null;
  const mutate = createMutationReplay<Result>(
    (result) => result === null || (typeof result === 'object' && 'token' in result),
    { now, ttlMs: CODE_WINDOW_MS },
  );
  const replaySecret = randomBytes(32);

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    if (!can({ service: 'visitor' }, 'auth.sign_in')) {
      return sendError(response, 403, 'permission_denied', 'You cannot sign in.');
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', `Use POST for ${path}.`);
    }

    const input = await readJson(request);
    if (!object(input) || ('phone' in input) === ('email' in input)) {
      return invalid(response, 'identity');
    }
    const phone = typeof input.phone === 'string' && E164_PATTERN.test(input.phone) ? input.phone : null;
    const email = normaliseEmail(input.email);
    if (!phone && !email) return invalid(response, 'email' in input ? 'email' : 'phone');
    const isPin = path === '/v1/auth/pin';
    const channel = isPin && phone ? readChannel(input.channel) : 'sms';
    if (!channel) return invalidChannel(response);
    const pin = readPin(input.pin);
    if (!isPin && !pin) return invalid(response, 'pin');
    if (email ? !service.emailAvailable : !service.signInAvailable) return signInUnavailable(response);

    response.setHeader('Cache-Control', 'no-store');
    const fingerprint = createHmac('sha256', replaySecret).update(JSON.stringify([phone, email, pin, channel])).digest('hex');
    return mutate(request, response, `visitor:${path}`, path, () => ({
      run: async () => {
        try {
          if (isPin) {
            const address = clientAddress(request, clientIpHeader);
            return email ? await service.requestEmailPin(email, address) : await service.requestPin(phone!, channel, address);
          }
          return email ? await service.signInByEmail(email, pin!, mutationKey(request)) : await service.signIn(phone!, pin!, mutationKey(request));
        } catch (error) {
          if (error instanceof EmailDeliveryError) return 'sign_in_unavailable';
          throw error;
        }
      },
    }), async (result, replayed) => {
      if (result === null) { response.writeHead(202).end(); return; }
      if (result === 'sign_in_unavailable') return signInUnavailable(response);
      if (result === 'invalid_pin') return invalidPin(response);
      if ('retryAfterSeconds' in result) return pinWait(response, result, !isPin);
      if (replayed) {
        const account = await service.authenticate(result.token);
        if (!account || account === 'unavailable') return invalidPin(response);
      }
      sendJson(response, 200, result);
    }, { body: fingerprint });
  };
}

const readPin = (value: unknown) =>
  typeof value === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(value) ? value : undefined;

const readChannel = (value: unknown): PhoneChannel | undefined =>
  value === undefined || value === 'sms' ? 'sms' : value === 'whatsapp' ? value : undefined;

const invalidChannel = (response: ServerResponse) =>
  sendError(response, 400, 'validation_failed', 'Choose SMS or WhatsApp.', { field: 'channel' });

const invalidPin = (response: ServerResponse) => sendError(response, 401, 'invalid_pin', 'That PIN is not right.');

const signInUnavailable = (response: ServerResponse) =>
  sendError(response, 503, 'sign_in_unavailable', 'Sign-in is unavailable.');

const pinWait = (response: ServerResponse, { retryAfterSeconds, reason }: CodeWait, verify: boolean) =>
  sendRateLimited(response, retryAfterSeconds,
    reason === 'sms_paused' ? 'SMS codes are paused.' : reason === 'too_many_codes' ? 'Too many codes were requested.'
      : reason === 'new_pin_required' || verify ? 'Too many wrong PINs. Ask for a new PIN after the wait.'
        : 'Wait before asking for another PIN.',
    reason ?? (verify ? 'new_pin_required' : undefined));

export interface MeDeps {
  service: AccountService;
  clientIpHeader?: string;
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

/** Counts a change against the account's limit. Over it: answers 429 and returns true. */
export async function tooManyChanges(
  request: IncomingMessage, response: ServerResponse, service: AccountService, userId: string,
) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method ?? '')) return false;
  const seconds = await service.writeWait(userId);
  if (seconds === undefined) return false;
  sendRateLimited(response, seconds, 'Too many changes. Wait before the next one.', 'too_many_requests');
  return true;
}

/**
 * The signed-in account, or null after sending 401, 503, 403 `account_suspended` or 429. A suspended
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
  if (await tooManyChanges(request, response, service, user.id)) return;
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
  sendJson(response, 200, await fullMeBody(user, deps, true));
}

async function fullMeBody(user: UserAccount, deps: MeDeps, includeSurname = false): Promise<MeResponse> {
  // /v1/me is the app's first call: a storage fault must cost the photo, not the sign-in.
  const photoUrl = user.photoPath && deps.storage
    ? await deps.storage.signedReadUrl(user.photoPath, PROFILE_PHOTO_READ_TTL_SECONDS).catch(() => null)
    : null;
  const { email, emailVerified, pendingEmail, socialProviders } = await deps.service.readEmail(user.id);
  const body: MeResponse = {
    ...meBody(user), first_name: user.firstName ?? null, ...(includeSurname && { surname: user.surname ?? null }),
    photo_url: photoUrl, email, email_verified: emailVerified, pendingEmail, phone: user.phone ?? null,
  };
  if (can(user, 'account.manage', { ownerId: user.id })) {
    body.settings = settingsBody(await deps.service.readSettings(user.id));
    body.social_providers = socialProviders;
    if (deps.policyUrls && Object.keys(deps.policyUrls).length) body.policy_urls = deps.policyUrls;
  }
  return body;
}

type EmailResult = MeResponse | 'email_unavailable' | 'email_taken' | 'invalid_pin' | false | CodeWait;

export function createEmailRoutes(deps: MeDeps) {
  const replaySecret = randomBytes(32);
  const mutate = createMutationReplay<EmailResult>(
    (result) => typeof result === 'object' && !('retryAfterSeconds' in result),
    { now: deps.now, ttlMs: CODE_WINDOW_MS },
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
            ? await deps.service.saveEmail(user.id, email, clientAddress(request, deps.clientIpHeader))
            : await deps.service.verifyEmail(user.id, pin!, mutationKey(request));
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
        return pinWait(response, result, verify);
      }
      sendJson(response, 200, result);
    }, { body: email ?? createHmac('sha256', replaySecret).update(pin!).digest('hex') });
  };
}

export function createPhoneRoutes(deps: MeDeps) {
  type Result = MeResponse | CodeWait | 'invalid_pin' | 'phone_taken' | 'phone_exists' | 'sign_in_unavailable' | null;
  const secret = randomBytes(32);
  const mutate = createMutationReplay<Result>((result) => result === null
    || result === 'phone_taken' || result === 'phone_exists' || (typeof result === 'object' && !('retryAfterSeconds' in result)),
  { now: deps.now, ttlMs: CODE_WINDOW_MS });

  return async (request: IncomingMessage, response: ServerResponse, verify: boolean) => {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', 'Use POST for this request.');
    }
    const user = await signedIn(request, response, deps);
    if (!user) return;
    if (!can(user, 'account.phone', { ownerId: user.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', { permission: 'account.phone' });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    const input = await readJson(request);
    if (!object(input) || typeof input.phone !== 'string' || !E164_PATTERN.test(input.phone)) {
      return invalid(response, 'phone');
    }
    const phone = input.phone;
    const channel = verify ? 'sms' : readChannel(input.channel);
    if (!channel) return invalidChannel(response);
    if (!deps.service.signInAvailable) return signInUnavailable(response);
    const pin = readPin(input.pin);
    if (verify && !pin) return invalidPin(response);
    const fingerprint = createHmac('sha256', secret).update(JSON.stringify([phone, pin, channel])).digest('hex');
    response.setHeader('Cache-Control', 'no-store');
    return mutate(request, response, user.id, verify ? 'me.phone.verify' : 'me.phone', () => ({
      run: async () => {
        if (!verify) {
          if (user.phone) return 'phone_exists';
          return deps.service.requestPin(phone, channel, clientAddress(request, deps.clientIpHeader), user.id);
        }
        const result = await deps.service.verifyPhone(user.id, phone, pin!, mutationKey(request));
        return result === true ? fullMeBody({ ...user, phone }, deps) : result;
      },
    }), (result) => {
      if (result === null) { response.writeHead(202).end(); return; }
      if (result === 'invalid_pin') return invalidPin(response);
      if (result === 'sign_in_unavailable') return signInUnavailable(response);
      if (result === 'phone_exists') return sendError(response, 409, result, 'Your account already has a phone.');
      if (result === 'phone_taken') return sendError(response, 409, result, 'That phone is already in use.');
      if ('retryAfterSeconds' in result) return pinWait(response, result, verify);
      sendJson(response, 200, result);
    }, { body: fingerprint });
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
    details = { firstName, surname };
    if (Object.hasOwn(input, 'date_of_birth') || !user.detailsComplete) {
      const born = parseIsoDate(input.date_of_birth);
      const today = new Date((deps.now ?? Date.now)());
      if (!born || Date.UTC(born.year, born.month - 1, born.day) > today.getTime()) return invalid(response, 'date_of_birth');
      if (ageInYears(born, today) < MIN_AGE_YEARS) return invalid(response, 'date_of_birth', 'under_minimum_age');
      details.dateOfBirth = input.date_of_birth as string;
    }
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
