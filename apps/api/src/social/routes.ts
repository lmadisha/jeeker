import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';
import { EncryptJWT, jwtDecrypt, type JWTPayload } from 'jose';

import type { AccountService, SocialTicket } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { CODE_WINDOW_MS } from '../accounts/verification-code';
import { bearerToken } from '../adapters/auth';
import { bareOrigin, sha256url, type GoogleAdapter } from '../adapters/google';
import { clientAddress, readJson, sendError, sendJson, sendRateLimited } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';

const STATE_TTL_MS = 10 * 60_000;
const TICKET_TTL_MS = 15 * 60_000;
const REQUESTS_PER_MINUTE = 60;
const challengeShape = /^[\w-]{43}$/;
const verifierShape = /^[\w-]{43,128}$/;

export interface SocialDeps {
  service: AccountService;
  google?: GoogleAdapter;
  webOrigin?: string;
  secret?: string;
  clientIpHeader?: string;
  now?: () => number;
  /** Sends the email about a changed way to sign in at once. */
  kickEmailOutbox?: () => void;
}

type Body = Record<string, unknown> | null | undefined;
type SessionResult = Awaited<ReturnType<AccountService['signInBySocial']>>;
/** `app` is the state of a phone, which the website's callback does not take, and the other way round. */
type Kind = 'state' | 'app' | 'ticket';

const random = () => randomBytes(32).toString('base64url');

/** Why Google's answer was refused: code or name only, as its message can hold the answer. */
function logRefused(error: unknown) {
  const { code, name } = error as { code?: unknown; name?: string };
  console.warn('Google sign-in failed:', typeof code === 'string' ? code : name);
}

/** Sign in with Google (#163), and adding Google to the signed-in account (#165). */
export function createSocialRoutes({
  service, google, webOrigin, secret, clientIpHeader, now = Date.now, kickEmailOutbox,
}: SocialDeps) {
  const origin = bareOrigin(webOrigin);
  const returnUrl = origin && new URL('/oauth-return', origin);
  const config = google && returnUrl && secret && Buffer.byteLength(secret) >= 32 && service.socialAvailable
    ? { google, returnUrl, key: createHmac('sha256', secret).update('social-sign-in').digest() }
    : undefined;
  const replaySecret = randomBytes(32);
  const replayOptions = { now, ttlMs: CODE_WINDOW_MS };
  const startOnce = createMutationReplay<{ url: string }>(() => true, replayOptions);
  const sessionOnce = createMutationReplay<SessionResult>((result) => typeof result === 'object', replayOptions);
  const addOnce = createMutationReplay<boolean>((added) => added, replayOptions);
  const tokenOnce = createMutationReplay<string | undefined>((ticket) => ticket !== undefined, replayOptions);

  const seal = (payload: JWTPayload, kind: Kind, endsAt: number, id: string = randomUUID()) => new EncryptJWT(payload)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setAudience(kind).setJti(id)
    .setIssuedAt(new Date(now())).setExpirationTime(new Date(endsAt)).encrypt(config!.key);

  async function open(value: unknown, kind: Kind) {
    if (typeof value !== 'string' || value.length > 4096) return;
    try {
      const { payload } = await jwtDecrypt(value, config!.key, {
        audience: kind, keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
        requiredClaims: ['jti', 'exp'], currentDate: new Date(now()),
      });
      return payload;
    } catch { /* Forged, changed or expired. */ }
  }

  /** The ticket of this browser: it also has the verifier whose challenge is inside. */
  async function proven(input: Body): Promise<SocialTicket | undefined> {
    const ticket = await open(input?.ticket, 'ticket');
    const verifier = input?.verifier;
    if (!ticket?.jti || !ticket.exp || typeof ticket.at !== 'number' || ticket.provider !== 'google' || !ticket.sub ||
        typeof verifier !== 'string' || !verifierShape.test(verifier) || sha256url(verifier) !== ticket.challenge) return;
    // A ticket of the website has one time for both.
    const startedAt = typeof ticket.startedAt === 'number' ? ticket.startedAt : ticket.at;
    return { provider: 'google', subject: ticket.sub, id: ticket.jti, issuedAt: ticket.at, startedAt, expiresAt: ticket.exp * 1000 };
  }

  const fingerprint = (...values: unknown[]) => createHmac('sha256', replaySecret)
    .update(JSON.stringify(values)).digest('hex');

  const tooMany = (request: IncomingMessage) => service.waitFor(
    'social-sign-in', clientAddress(request, clientIpHeader), REQUESTS_PER_MINUTE, 60_000);

  const unavailable = (response: ServerResponse) =>
    sendError(response, 503, 'sign_in_unavailable', 'Sign-in with Google is unavailable.');

  const expired = (response: ServerResponse) =>
    sendError(response, 401, 'unauthenticated', 'Sign-in expired. Start again.');

  const readBody = async (request: IncomingMessage) => await readJson(request, 8192) as Body;

  async function callback(request: IncomingMessage, response: ServerResponse) {
    const back = (params: Record<string, string>) => {
      const location = new URL(config!.returnUrl);
      // A fragment, so that the ticket reaches no server.
      location.hash = new URLSearchParams(params).toString();
      response.writeHead(303, { Location: location.href }).end();
    };
    // The browser is here by a redirect from Google: every problem goes back to our own page.
    try {
      if (await tooMany(request)) return back({ error: 'failed' });
      const query = new URL(request.url!, 'http://localhost').searchParams;
      const state = await open(query.get('state'), 'state');
      const { challenge, nonce, verifier } = state ?? {};
      if (typeof challenge !== 'string' || typeof nonce !== 'string' || typeof verifier !== 'string') {
        return back({ error: 'failed' });
      }
      if (query.has('error')) return back({ error: query.get('error') === 'access_denied' ? 'cancelled' : 'failed' });
      const code = query.get('code');
      if (!code) return back({ error: 'failed' });
      let subject: string;
      try {
        subject = await config!.google.verify(code, nonce, verifier);
      } catch (error) {
        logRefused(error);
        return back({ error: 'failed' });
      }
      // `at` in milliseconds: `iat` has whole seconds only, too coarse to compare with a removal.
      return back({ ticket: await seal({ provider: 'google', sub: subject, challenge, at: now() }, 'ticket', now() + TICKET_TTL_MS) });
    } catch {
      return back({ error: 'failed' });
    }
  }

  async function start(request: IncomingMessage, response: ServerResponse) {
    const wait = await tooMany(request);
    if (wait) return sendRateLimited(response, wait, 'Try signing in again shortly.');
    const challenge = (await readBody(request))?.challenge;
    if (typeof challenge !== 'string' || !challengeShape.test(challenge)) return invalid(response, 'challenge');
    return startOnce(request, response, 'visitor:social', 'social.start', () => ({
      run: async () => {
        const nonce = random();
        const verifier = random();
        const state = await seal({ challenge, nonce, verifier }, 'state', now() + STATE_TTL_MS);
        return { url: config!.google.authorize(state, nonce, verifier).href };
      },
    }), (result) => sendJson(response, 200, result), { body: challenge });
  }

  /** What a phone needs for Google's dialog. The verifier stays in the app: the state holds only its challenge. */
  async function nonce(request: IncomingMessage, response: ServerResponse) {
    const wait = await tooMany(request);
    if (wait) return sendRateLimited(response, wait, 'Try signing in again shortly.');
    const [value, verifier] = [random(), random()];
    const state = await seal({ challenge: sha256url(verifier), nonce: value, at: now() }, 'app', now() + STATE_TTL_MS);
    sendJson(response, 200, { client_id: config!.google.clientId, nonce: value, state, verifier });
  }

  /** Turns the ID token that a phone got from Google into the ticket that the website gets. */
  async function token(request: IncomingMessage, response: ServerResponse) {
    const wait = await tooMany(request);
    if (wait) return sendRateLimited(response, wait, 'Try signing in again shortly.');
    const input = await readBody(request);
    const state = await open(input?.state, 'app');
    const { challenge, nonce, at: startedAt } = state ?? {};
    const idToken = input?.id_token;
    if (!state?.jti || typeof challenge !== 'string' || typeof nonce !== 'string' || typeof startedAt !== 'number' ||
        typeof idToken !== 'string' || idToken.length > 4096) return expired(response);
    return tokenOnce(request, response, 'visitor:social', 'social.token', () => ({
      run: async () => {
        let subject: string;
        try {
          subject = await config!.google.verifyIdToken(idToken, nonce);
        } catch (error) {
          return void logRefused(error);
        }
        // Both times are our own, as Google's clock may be off. The end and the id come from the state, so that
        // all tickets of one attempt end together and count as one.
        return seal({ provider: 'google', sub: subject, challenge, at: now(), startedAt },
          'ticket', startedAt + TICKET_TTL_MS, state.jti);
      },
    }), (ticket) => {
      if (!ticket) return expired(response);
      sendJson(response, 200, { ticket });
    }, { body: fingerprint(idToken, input?.state) });
  }

  async function session(request: IncomingMessage, response: ServerResponse) {
    const wait = await tooMany(request);
    if (wait) return sendRateLimited(response, wait, 'Try signing in again shortly.');
    const input = await readBody(request);
    const ticket = await proven(input);
    if (!ticket) return expired(response);
    return sessionOnce(request, response, 'visitor:social', 'social.session', () => ({
      run: () => service.signInBySocial(ticket, mutationKey(request)),
    }), async (result, replayed) => {
      if (result === 'code_required') return sendJson(response, 200, { code_required: true });
      if (result === 'ticket_used') return expired(response);
      if (replayed) {
        const account = await service.authenticate(result.token);
        if (!account || account === 'unavailable') return expired(response);
      }
      sendJson(response, 200, result);
    }, { body: fingerprint(input?.ticket, input?.verifier) });
  }

  /** The signed-in person who may change how their own account is opened. Otherwise the answer has been sent. */
  async function owner(request: IncomingMessage, response: ServerResponse) {
    const user = await signedIn(request, response, { service });
    if (!user) return;
    if (!can(user, 'account.manage', { ownerId: user.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'account.manage', level_required: 1,
      });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    return user;
  }

  async function add(request: IncomingMessage, response: ServerResponse) {
    const user = await owner(request, response);
    if (!user) return;
    const input = await readBody(request);
    if (!config) return unavailable(response);
    const ticket = await proven(input);
    if (!ticket) return invalid(response, 'ticket');
    const token = bearerToken(request.headers.authorization);
    return addOnce(request, response, user.id, 'me.social', () => ({
      run: async () => {
        const added = await service.addSocial(token, ticket);
        if (added) kickEmailOutbox?.();
        return added;
      },
    }), (added) => {
      if (!added) return sendError(response, 409, 'invalid_state', 'Google could not be added to this account.');
      response.writeHead(204).end();
    }, { body: fingerprint(input?.ticket, input?.verifier) });
  }

  /**
   * Works also where Google is switched off. No stored answer: a repeat removes again, also what was added in between.
   * A stored one could say "removed" while Google is on the account.
   */
  async function remove(request: IncomingMessage, response: ServerResponse) {
    const user = await owner(request, response);
    if (!user) return;
    await service.removeSocial(user.id, bearerToken(request.headers.authorization), 'google');
    kickEmailOutbox?.();
    response.writeHead(204).end();
  }

  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const route = path === '/v1/auth/social' ? { method: 'GET' }
      : path === '/v1/auth/social/google/start' ? { method: 'POST', run: start }
        : path === '/v1/auth/social/google/callback' ? { method: 'GET', run: callback }
          : path === '/v1/auth/social/google/nonce' ? { method: 'GET', run: nonce }
            : path === '/v1/auth/social/google/token' ? { method: 'POST', run: token }
              : path === '/v1/auth/social/session' ? { method: 'POST', run: session }
                : path === '/v1/me/social' ? { method: 'POST', run: add }
                  : path === '/v1/me/social/google' ? { method: 'DELETE', run: remove }
                    : undefined;
    if (!route) return sendError(response, 404, 'not_found', 'Sign-in route not found.');
    if (request.method !== route.method) {
      response.setHeader('Allow', route.method);
      return sendError(response, 405, 'method_not_allowed', `Use ${route.method} for ${path}.`);
    }
    // Adding and removing Google check the signed-in account themselves.
    const own = route.run === add || route.run === remove;
    if (!own && !can({ service: 'visitor' }, 'auth.sign_in')) {
      return sendError(response, 403, 'permission_denied', 'You cannot sign in.');
    }
    if (!route.run) return sendJson(response, 200, { providers: config ? ['google'] : [] });
    if (!config && !own) return unavailable(response);
    return route.run(request, response);
  };
}
