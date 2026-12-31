// @vitest-environment jsdom

import { socialProviders } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { SessionProvider, useSession } from '../session';
import { SESSION_TOKEN_KEY, writeToken } from '../token-storage';
import OAuthReturn from './OAuthReturn';
import Pin from './Pin';
import Welcome from './Welcome';

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

type Reply = { status?: number; body?: unknown } | 'lost' | 'cut off' | 'never' | Promise<Response>;
type Sent = { path: string; headers: Record<string, string>; body: unknown };

const proof = { ticket: 'fixture-ticket', verifier: 'fixture-verifier' };
const verifierKey = 'jeeker:oauth-verifier';
let replies: Record<string, Reply[]>;
let sent: Sent[];
let session: ReturnType<typeof useSession>;
let root: Root;
let container: HTMLDivElement;

function Probe() {
  session = useSession();
  return null;
}

/** The last reply for a path is used again for every later request. */
function fetchStub(url: string, init: { headers: Record<string, string>; body?: string }) {
  const path = url.slice(url.indexOf('/v1/'));
  sent.push({ path, headers: init.headers, body: init.body && JSON.parse(init.body) });
  const queue = replies[path] ?? [{ body: {} }];
  const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
  if (reply === 'never') return new Promise<Response>(() => {});
  if (reply === 'lost') return Promise.reject(new TypeError('connection failed'));
  if (reply === 'cut off') return Promise.resolve(new Response('{"tok'));
  if (reply instanceof Promise) return reply;
  // A 204 has no body.
  return Promise.resolve(new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 }));
}

const posts = (path: string) => sent.filter((request) => request.path === path);
const keys = (path: string) => posts(path).map((request) => request.headers['Idempotency-Key']);
const refusal = (status: number, code: string): Reply => ({ status, body: { error: { code } } });
/** An answer that comes when the test says so. */
function late(status: number, body?: unknown) {
  let answer!: () => void;
  const reply = new Promise<Response>((resolve) => { answer = () => resolve(new Response(body ? JSON.stringify(body) : null, { status })); });
  return { reply, answer: () => act(async () => { answer(); await new Promise((resolve) => setTimeout(resolve, 20)); }) };
}
const buttons = () => [...container.querySelectorAll('button')];
const labels = () => buttons().map((button) => button.textContent);
const button = (label: string) => buttons().find((entry) => entry.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const render = async (page: ReactNode) => {
  await act(async () => root.render(<SessionProvider><Probe />{page}</SessionProvider>));
  await settle();
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(fetchStub));
  replies = { '/v1/auth/social': [{ body: { providers: [] } }] };
  sent = [];
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

/** Any answer tells the client that the API is reachable again, as the app's own probe does. */
const reconnect = () => act(async () => {
  replies = { '/v1/auth/social': [{ body: { providers: [] } }] };
  await socialProviders({ baseUrl: '' });
});

afterEach(async () => {
  await reconnect();
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// Welcome

const offered = { '/v1/auth/social': [{ body: { providers: ['google'] } }] as Reply[] };
const googleButton = () => button(en.signIn.continueGoogle);

test('the Google button keeps its place, hidden, until the API offers Google', async () => {
  replies = { '/v1/auth/social': ['never'] };
  await render(<Welcome />);
  expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueGoogle, en.signIn.continueEmail]);
  expect(googleButton().style.visibility).toBe('hidden');
});

test('an offered Google button is shown, with the G unnamed', async () => {
  replies = offered;
  await render(<Welcome />);
  expect(googleButton().style.visibility).not.toBe('hidden');
  expect(googleButton().querySelector('img')!.getAttribute('alt')).toBe('');
});

test.each<[string, Reply]>([
  ['is not offered', { body: { providers: [] } }], ['cannot be asked', 'lost'], ['is cut off while answering', 'cut off'],
])(
  'there is no Google button when Google %s', async (_case, reply) => {
    replies = { '/v1/auth/social': [reply] };
    await render(<Welcome />);
    expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueEmail]);
  });

test('the button keeps a verifier, sends its hash and works again after Back on Google’s page', async () => {
  replies = { ...offered, '/v1/auth/social/google/start': [{ body: { url: '#google' } }] };
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  await settle();
  const verifier = sessionStorage.getItem(verifierKey)!;
  expect(verifier).toMatch(/^[\w-]{43}$/);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  expect(posts('/v1/auth/social/google/start')[0]!.body).toEqual({ challenge: Buffer.from(hash).toString('base64url') });
  expect(window.location.hash).toBe('#google');
  expect(googleButton().disabled).toBe(true);
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  expect(googleButton().disabled).toBe(false);
});

test.each<[string, () => Promise<unknown>]>([
  ['Continue with phone', () => click(en.signIn.continuePhone)],
  ['Continue with email', () => click(en.signIn.continueEmail)],
  ['leaving the page', () => render(null)],
  ['Back out of the browser’s memory', () => act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); })],
])('after %s a slow start leads nowhere', async (_case, go) => {
  const start = late(200, { url: '#google' });
  replies = { ...offered, '/v1/auth/social/google/start': [start.reply] };
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  await go();
  await start.answer();
  expect(window.location.hash).toBe('');
  expect(sessionStorage.getItem(verifierKey)).toBeNull();
});

test.each<[string, Reply, string]>([
  ['a lost connection', 'lost', errorText('network_error')],
  ['a refusal', refusal(503, 'sign_in_unavailable'), en.signIn.socialFailed],
])('a start that fails with %s says why and can be tried again', async (_case, reply, message) => {
  replies = { ...offered, '/v1/auth/social/google/start': [reply] };
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  await settle();
  expect(container.querySelector('[role=alert]')!.textContent).toContain(message);
  expect(googleButton().disabled).toBe(false);
});

test('with a ticket Welcome is One more step, and both ways keep the ticket', async () => {
  await render(<Welcome />);
  await act(async () => session.setSocialTicket(proof));
  expect(container.querySelector('h1')!.textContent).toBe(en.signIn.socialLinkTitle);
  expect(container.textContent).toContain(en.signIn.socialLinkBody);
  expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueEmail, en.signIn.socialLinkSkip]);
  await click(en.signIn.continuePhone);
  await click(en.signIn.continueEmail);
  expect(router.push.mock.calls).toEqual([['/phone'], ['/sign-in-email']]);
  expect(session.socialTicket).toEqual(proof);
});

test('Continue without Google forgets the ticket and shows Welcome in place, with focus on its title', async () => {
  await render(<Welcome />);
  await act(async () => session.setSocialTicket(proof));
  await click(en.signIn.socialLinkSkip);
  expect(session.socialTicket).toBeUndefined();
  expect(container.querySelector('h1')!.textContent).toBe(en.signIn.welcomeTitle);
  expect(document.activeElement!.textContent).toBe(en.signIn.welcomeTitle);
});

test('a sign-in and a sign-out forget the ticket', async () => {
  await render(null);
  await act(async () => session.setSocialTicket(proof));
  await act(async () => session.signIn('fixture-token'));
  expect(session.socialTicket).toBeUndefined();
  await act(async () => session.setSocialTicket(proof));
  await act(async () => session.signOut());
  expect(session.socialTicket).toBeUndefined();
});

// After the code

const signedInReply = { '/v1/auth/session': [{ body: { token: 'fixture-new' } }] as Reply[] };

async function enterCode(ticket: boolean, onPhoneVerified?: () => void) {
  await render(<Pin onPhoneVerified={onPhoneVerified} />);
  await act(async () => {
    session.startPin('fixture@example.net', 0, 'email');
    if (ticket) session.setSocialTicket(proof);
  });
  const input = container.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, '123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => container.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
  await settle();
}

test('without a ticket the right code signs in at once', async () => {
  replies = signedInReply;
  await enterCode(false);
  expect(session.token).toBe('fixture-new');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(container.textContent).not.toContain(en.signIn.socialAddTitle);
});

test('adding a phone number never asks about Google', async () => {
  const verified = vi.fn();
  await enterCode(true, verified);
  expect(verified).toHaveBeenCalledOnce();
  expect(container.textContent).not.toContain(en.signIn.socialAddTitle);
});

test('with a ticket the person is asked first, and Add Google sends it with the new session', async () => {
  replies = { ...signedInReply, '/v1/me/social': [{ status: 204 }] };
  await enterCode(true);
  expect(container.textContent).toContain(en.signIn.socialAddBody);
  expect(labels()).toEqual([en.signIn.socialAdd, en.signIn.socialAddSkip]);
  expect(document.activeElement!.textContent).toBe(en.signIn.socialAddTitle);
  expect(session.token).toBeNull();
  expect(posts('/v1/me/social')).toEqual([]);
  await click(en.signIn.socialAdd);
  await settle();
  expect(posts('/v1/me/social')[0]).toMatchObject({ body: proof, headers: { Authorization: 'Bearer fixture-new' } });
  expect(session.token).toBe('fixture-new');
  expect(router.replace).toHaveBeenCalledWith('/');
});

test('Not now sends nothing and signs in', async () => {
  replies = signedInReply;
  await enterCode(true);
  await click(en.signIn.socialAddSkip);
  expect(posts('/v1/me/social')).toEqual([]);
  expect(session.token).toBe('fixture-new');
  expect(session.socialTicket).toBeUndefined();
});

test.each([403, 409, 422])('a refusal (%i) says that Google was not added and only lets the person continue', async (status) => {
  replies = { ...signedInReply, '/v1/me/social': [refusal(status, 'invalid_state')] };
  await enterCode(true);
  await click(en.signIn.socialAdd);
  await settle();
  expect(container.textContent).toContain(en.signIn.socialAddFailed);
  expect(labels()).toEqual([en.signIn.verify]);
  expect(session.token).toBeNull();
  await click(en.signIn.verify);
  expect(session.token).toBe('fixture-new');
});

test('a lost connection keeps both buttons, and the repeat sends the same key', async () => {
  replies = { ...signedInReply, '/v1/me/social': ['lost', { status: 204 }] };
  await enterCode(true);
  await click(en.signIn.socialAdd);
  await settle();
  expect(container.textContent).toContain(errorText('network_error'));
  expect(labels()).toEqual([en.signIn.socialAdd, en.signIn.socialAddSkip]);
  await reconnect();
  await click(en.signIn.socialAdd);
  await settle();
  expect(keys('/v1/me/social')).toEqual([expect.any(String), keys('/v1/me/social')[0]]);
  expect(session.token).toBe('fixture-new');
});

test.each(['before', 'after'])('an answer %s this tab hears of a sign-in in another tab does not replace that', async (when) => {
  const added = late(204);
  replies = { ...signedInReply, '/v1/me/social': [added.reply] };
  await enterCode(true);
  await click(en.signIn.socialAdd);
  writeToken('fixture-other-tab');
  const hear = () => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: SESSION_TOKEN_KEY })); });
  if (when === 'after') await hear();
  await added.answer();
  if (when === 'before') await hear();
  expect(session.token).toBe('fixture-other-tab');
});

test('while Google is being added both buttons are disabled', async () => {
  replies = { ...signedInReply, '/v1/me/social': ['never'] };
  await enterCode(true);
  await click(en.signIn.socialAdd);
  expect(buttons().map((entry) => entry.disabled)).toEqual([true, true]);
});

// /oauth-return

const sessionPath = '/v1/auth/social/session';

async function comeBack(fragment: string, verifier: string | null = proof.verifier, strict = false) {
  window.history.replaceState(null, '', `/oauth-return#${fragment}`);
  if (verifier) sessionStorage.setItem(verifierKey, verifier);
  await render(strict ? <StrictMode><OAuthReturn /></StrictMode> : <OAuthReturn />);
}

function expectCleared() {
  expect(window.location.hash).toBe('');
  expect(sessionStorage.getItem(verifierKey)).toBeNull();
}

test('a good return signs in once and never shows a failure, not even on the remounted page', async () => {
  replies = { [sessionPath]: [{ body: { token: 'fixture-new' } }] };
  const seen: string[] = [];
  const observer = new MutationObserver(() => { seen.push(container.textContent ?? ''); });
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  await comeBack('ticket=fixture-ticket', proof.verifier, true);
  observer.disconnect();
  expect(posts(sessionPath).map((request) => request.body)).toEqual([proof]);
  expect(session.token).toBe('fixture-new');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(seen.join()).toContain(en.signIn.socialFinishing);
  expect(seen.join()).not.toContain(en.signIn.socialFailed);
  expect(container.querySelector('[role=alert]')).toBeNull();
  expectCleared();
});

test('an unknown Google account keeps the ticket in memory and goes to /', async () => {
  replies = { [sessionPath]: [{ body: { code_required: true } }] };
  await comeBack('ticket=fixture-ticket');
  expect(session.socialTicket).toEqual(proof);
  expect(session.token).toBeNull();
  expect(router.replace).toHaveBeenCalledWith('/');
  expectCleared();
});

test.each([['cancelled', en.signIn.socialCancelled], ['failed', en.signIn.socialFailed]])(
  'a return with error=%s says so and offers only Back', async (error, message) => {
    await comeBack(`error=${error}`);
    expect(container.querySelector('[role=alert]')!.textContent).toContain(message);
    expect(labels()).toEqual([en.push.back]);
    await click(en.push.back);
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(sent).toEqual([]);
    expectCleared();
  });

test('a ticket without a verifier fails and nothing is sent', async () => {
  await comeBack('ticket=fixture-ticket', null);
  expect(container.textContent).toContain(en.signIn.socialFailed);
  expect(sent).toEqual([]);
  expectCleared();
});

test('a refused ticket says that sign-in failed, without a retry', async () => {
  replies = { [sessionPath]: [refusal(401, 'unauthenticated')] };
  await comeBack('ticket=fixture-ticket');
  expect(container.textContent).toContain(en.signIn.socialFailed);
  expect(labels()).toEqual([en.push.back]);
});

test.each<[string, Reply, string]>([
  ['A lost connection', 'lost', errorText('network_error')],
  ['An answer that was cut off', 'cut off', errorText('unknown')],
])('%s is tried again with the same ticket and key', async (_case, reply, message) => {
  replies = { [sessionPath]: [reply, { body: { token: 'fixture-new' } }] };
  await comeBack('ticket=fixture-ticket');
  expect(container.textContent).toContain(message);
  expect(labels()).toEqual([en.screenState.retry, en.push.back]);
  await click(en.screenState.retry);
  await settle();
  expect(posts(sessionPath).map((request) => request.body)).toEqual([proof, proof]);
  expect(keys(sessionPath)).toEqual([expect.any(String), keys(sessionPath)[0]]);
  expect(session.token).toBe('fixture-new');
});

test('somebody who is signed in goes to / and sees no failure', async () => {
  writeToken('fixture-old');
  await comeBack('ticket=fixture-ticket');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(posts(sessionPath)).toEqual([]);
  expect(container.querySelector('[role=alert]')).toBeNull();
  expectCleared();
});
