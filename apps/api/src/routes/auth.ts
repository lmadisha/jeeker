import type { IncomingMessage, ServerResponse } from 'node:http';

import { E164_PATTERN, MAX_PIN_ATTEMPTS, PIN_LENGTH, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';

import type { AuthAdapter } from '../adapters/auth';
import { readJson, sendError, sendJson } from '../http';
import type { UserRepository } from '../repositories/users';

export interface AuthDeps {
  auth?: AuthAdapter;
  users?: UserRepository;
  now?: () => number;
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
export function createAuthRoutes({ auth, users, now = Date.now }: AuthDeps) {
  // ponytail: in-memory, per process. Replace with the database when the real provider lands.
  const replays = new Map<string, Stored>();
  const nextPinAt = new Map<string, number>();
  /** Wrong PINs since the last PIN was sent, by phone. At the cap the pending PIN is dead. */
  const wrongPins = new Map<string, number>();

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', `Use POST for ${path}.`);
    }
    if (!auth || !users) return sendError(response, 503, 'sign_in_unavailable', 'Sign-in is unavailable.');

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
      const wait = (nextPinAt.get(phone) ?? 0) - now();
      if (wait > 0) {
        const seconds = Math.ceil(wait / 1000);
        response.setHeader('Retry-After', String(seconds));
        return sendError(response, 429, 'pin_resend_too_soon', 'Wait before asking for another PIN.', {
          retry_after_seconds: seconds,
        });
      }
      await auth.requestPin(phone);
      wrongPins.delete(phone);
      nextPinAt.set(phone, now() + PIN_RESEND_WAIT_SECONDS * 1000);
      return succeed(202);
    }

    if ((wrongPins.get(phone) ?? 0) >= MAX_PIN_ATTEMPTS) {
      return sendError(response, 429, 'too_many_attempts', 'Too many wrong PINs. Ask for a new PIN.');
    }
    const session = await auth.verifyPin(phone, body.pin as string);
    if (!session) {
      wrongPins.set(phone, (wrongPins.get(phone) ?? 0) + 1);
      return sendError(response, 401, 'invalid_pin', 'That PIN is not right.');
    }
    wrongPins.delete(phone);
    await users.findOrCreateByProvider(session.providerUserId);
    succeed(200, { token: session.token });
  };
}
