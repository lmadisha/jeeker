// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { socialProviders } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { SessionProvider, useSession } from './src/session';
import AddGoogle from './src/signin/AddGoogle';
import Pin from './src/signin/Pin';
import Welcome from './src/signin/Welcome';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({
  installed: true,
  dialog: vi.fn<(clientId: string, nonce: string) => Promise<string | null>>(),
  router: { push: vi.fn(), dismissTo: vi.fn() },
  storage: new Map<string, string>(),
  storageBroken: false,
  focus: { on: true, listeners: new Set<() => void>() },
  back: [] as (() => boolean | null | undefined)[],
}));

vi.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => mocks.installed && name === 'GoogleSignIn' ? { signIn: mocks.dialog } : null,
}));
vi.mock('expo-router', async () => {
  const { useEffect, useSyncExternalStore } = await import('react');
  return {
    Redirect: () => null,
    useRouter: () => mocks.router,
    useFocusEffect: (callback: () => void | (() => void)) => {
      const focused = useSyncExternalStore((listener) => {
        mocks.focus.listeners.add(listener);
        return () => { mocks.focus.listeners.delete(listener); };
      }, () => mocks.focus.on);
      useEffect(() => focused ? callback() : undefined, [focused, callback]);
    },
  };
});
vi.mock('expo-file-system', () => ({
  Directory: class { exists = false; list() { return []; } create() {} delete() {} },
  File: class { exists = false; create() {} delete() {} textSync() { return ''; } writeSync() {} },
  Paths: { cache: 'cache', document: 'document' },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mocks.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (mocks.storageBroken) throw new Error('storage');
    mocks.storage.set(key, value);
  },
  deleteItemAsync: async (key: string) => { mocks.storage.delete(key); },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/pushDevices', () => ({ usePushDevices: () => ({ removePushDevices: async () => true, pushPending: false }) }));
vi.mock('react-native', () => {
  type Props = {
    children?: ReactNode; disabled?: boolean; onPress?: () => void; accessibilityRole?: string; accessibilityLabel?: string;
    importantForAccessibility?: string; style?: unknown; value?: string; onChangeText?: (value: string) => void;
  };
  const Box = ({ children }: Props) => <div>{children}</div>;
  return {
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    BackHandler: {
      addEventListener: (_event: string, listener: () => boolean) => {
        mocks.back.push(listener);
        return { remove: () => { mocks.back.splice(mocks.back.indexOf(listener), 1); } };
      },
    },
    Image: () => <img alt="" />,
    Platform: { OS: 'android' },
    Pressable: ({ children, disabled, onPress, accessibilityLabel, importantForAccessibility, style }: Props) => {
      const look = (typeof style === 'function' ? style({ pressed: false }) : style) as { opacity?: number };
      return (
        <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}
          data-screenreader={importantForAccessibility} data-opacity={look?.opacity}>{children}</button>
      );
    },
    ScrollView: Box,
    Switch: Box,
    Text: ({ children, accessibilityRole }: Props) => accessibilityRole === 'header' ? <h1>{children}</h1>
      : <span role={accessibilityRole === 'alert' ? 'alert' : undefined}>{children}</span>,
    TextInput: ({ value, onChangeText, accessibilityLabel }: Props) =>
      <input aria-label={accessibilityLabel} value={value} onChange={(event) => onChangeText!(event.target.value)} />,
    View: Box,
    useColorScheme: () => 'light',
  };
});

type Reply = { status?: number; body?: unknown } | 'lost' | 'never' | Promise<Response>;
type Sent = { path: string; headers: Record<string, string>; body: unknown };

const noncePath = '/v1/auth/social/google/nonce';
const tokenPath = '/v1/auth/social/google/token';
const sessionPath = '/v1/auth/social/session';
const addPath = '/v1/me/social';
const attempt = { client_id: 'fixture-client', nonce: 'fixture-nonce', state: 'fixture-state', verifier: 'fixture-verifier' };
const proof = { ticket: 'fixture-ticket', verifier: 'fixture-verifier' };
let replies: Record<string, Reply[]>;
let sent: Sent[];
let session: ReturnType<typeof useSession>;
let root: ReturnType<typeof createRoot>;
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
  if (reply instanceof Promise) return reply;
  // A 204 has no body.
  return Promise.resolve(new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 }));
}

const posts = (path: string) => sent.filter((request) => request.path === path);
const keys = (path: string) => posts(path).map((request) => request.headers['Idempotency-Key']);
const refusal = (status: number, code: string): Reply => ({ status, body: { error: { code } } });
const buttons = () => [...container.querySelectorAll('button')];
const name = (button: Element) => button.getAttribute('aria-label')!;
const labels = () => buttons().map(name);
const button = (label: string) => buttons().find((entry) => name(entry) === label)!;
const googleButton = () => button(en.signIn.continueGoogle);
const title = () => container.querySelector('h1')?.textContent;
const alerts = () => [...container.querySelectorAll('[role=alert]')].map((line) => line.textContent!.replace('⚠ ', ''));
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });
const click = async (label: string) => { await act(async () => button(label).click()); await settle(); };
const focus = (on: boolean) => act(async () => {
  mocks.focus.on = on;
  mocks.focus.listeners.forEach((listener) => listener());
});
/** Android's Back. true: the page took it. false: it goes on to the navigator. */
const pressBack = async () => {
  let taken = false;
  await act(async () => { taken = !!mocks.back.at(-1)?.(); });
  await settle();
  return taken;
};
/** An answer that comes when the test says so. */
function late<T>() {
  let resolveIt!: (value: T) => void;
  let rejectIt!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolveIt = done; rejectIt = fail; });
  const after = async (run: () => void) => { await act(async () => run()); await settle(); };
  return { promise, answer: (value: T) => after(() => resolveIt(value)), fail: () => after(() => rejectIt(new Error('late'))) };
}
const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const render = async (page: ReactNode) => {
  await act(async () => root.render(<SessionProvider><Probe />{page}</SessionProvider>));
  await settle();
};
const offered: Record<string, Reply[]> = { '/v1/auth/social': [{ body: { providers: ['google'] } }] };
const google = (): Record<string, Reply[]> => ({
  ...offered, [noncePath]: [{ body: attempt }], [tokenPath]: [{ body: { ticket: proof.ticket } }], [sessionPath]: [{ body: { token: 'fixture-new' } }],
});
/** Any answer tells the client that the API is reachable again, as the app's own probe does. */
const reconnect = () => act(async () => {
  replies = { ...replies, '/v1/auth/social': [{ body: { providers: ['google'] } }] };
  await socialProviders({ baseUrl: '' });
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(fetchStub));
  replies = google();
  sent = [];
  mocks.installed = true;
  mocks.storage.clear();
  mocks.storageBroken = false;
  mocks.focus.on = true;
  mocks.back.length = 0;
  mocks.dialog.mockReset().mockResolvedValue('fixture-id-token');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await reconnect();
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// The button

const ways = [en.signIn.continuePhone, en.signIn.continueGoogle, en.signIn.continueEmail];

test('the Google button keeps its place, hidden, until the API has answered', async () => {
  replies = { '/v1/auth/social': ['never'] };
  await render(<Welcome />);
  expect(labels()).toEqual(ways);
  expect(googleButton().disabled).toBe(true);
  expect(googleButton().dataset.opacity).toBe('0');
  expect(googleButton().dataset.screenreader).toBe('no-hide-descendants');
});

test('an offered Google button is shown and can be used', async () => {
  await render(<Welcome />);
  expect(googleButton().disabled).toBe(false);
  expect(googleButton().dataset.opacity).toBe('1');
  expect(googleButton().dataset.screenreader).toBe('auto');
});

test.each<[string, Reply]>([['is not offered', { body: { providers: [] } }], ['cannot be asked', refusal(500, 'internal')]])(
  'there is no Google button when Google %s', async (_case, reply) => {
    replies = { '/v1/auth/social': [reply] };
    await render(<Welcome />);
    expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueEmail]);
  });

test('the button comes when the app is online again', async () => {
  replies = { '/v1/auth/social': ['lost'] };
  await render(<Welcome />);
  expect(googleButton().dataset.opacity).toBe('0');
  await reconnect();
  await settle();
  expect(googleButton().dataset.opacity).toBe('1');
});

test('without the native piece there is no button, and the API is not asked', async () => {
  mocks.installed = false;
  vi.resetModules();
  const Fresh = (await import('./src/signin/Welcome')).default;
  const Provider = (await import('./src/session')).SessionProvider;
  await act(async () => root.render(<Provider><Fresh /></Provider>));
  await settle();
  expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueEmail]);
  expect(sent).toEqual([]);
});

test('Google gets the client and nonce, and the API the token with the state, then the ticket with its verifier', async () => {
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  expect(mocks.dialog.mock.calls).toEqual([['fixture-client', 'fixture-nonce']]);
  expect(posts(tokenPath).map(({ body }) => body)).toEqual([{ id_token: 'fixture-id-token', state: 'fixture-state' }]);
  expect(posts(sessionPath).map(({ body }) => body)).toEqual([proof]);
  expect(session.token).toBe('fixture-new');
  expect([...mocks.storage.values()].join()).not.toContain('fixture-id-token');
  expect([...mocks.storage.values()].join()).not.toContain(proof.ticket);
});

test('after Google’s answer the page says that sign-in is finishing, and the button waits', async () => {
  replies[tokenPath] = ['never'];
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  expect(container.textContent).toContain(en.signIn.socialFinishing);
  expect(googleButton().disabled).toBe(true);
});

const unknown = () => { replies[sessionPath] = [{ body: { code_required: true } }]; };

test('an unknown Google account shows One more step, and both ways on keep the ticket', async () => {
  unknown();
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  expect(title()).toBe(en.signIn.socialLinkTitle);
  expect(container.textContent).toContain(en.signIn.socialLinkBody);
  expect(labels()).toEqual([en.signIn.continuePhone, en.signIn.continueEmail, en.signIn.socialLinkSkip]);
  await click(en.signIn.continuePhone);
  await click(en.signIn.continueEmail);
  expect(mocks.router.push.mock.calls).toEqual([['/phone'], ['/sign-in-email']]);
  expect(session.socialTicket).toEqual(proof);
  expect(session.token).toBeNull();
});

test('Continue without Google, a sign-in and a sign-out forget the ticket', async () => {
  await render(<Welcome />);
  await act(async () => session.setSocialTicket(proof));
  await click(en.signIn.socialLinkSkip);
  expect(session.socialTicket).toBeUndefined();
  expect(title()).toBe(en.signIn.welcomeTitle);
  await act(async () => session.setSocialTicket(proof));
  await act(async () => session.signIn('fixture-token'));
  expect(session.socialTicket).toBeUndefined();
  await act(async () => session.setSocialTicket(proof));
  await act(async () => session.signOut());
  expect(session.socialTicket).toBeUndefined();
});

test('closing Google’s dialog says so and sends nothing more', async () => {
  mocks.dialog.mockResolvedValue(null);
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  expect(alerts()).toEqual([en.signIn.socialCancelled]);
  expect(posts(tokenPath)).toEqual([]);
  expect(googleButton().disabled).toBe(false);
});

test.each<[string, () => void, string]>([
  ['nonce request without a connection', () => { replies[noncePath] = ['lost', { body: attempt }]; }, errorText('network_error')],
  ['dialog', () => { mocks.dialog.mockRejectedValueOnce(new Error('no Google Play')); }, en.signIn.socialFailed],
  ['token request', () => { replies[tokenPath] = [refusal(401, 'unauthenticated'), { body: { ticket: proof.ticket } }]; }, en.signIn.socialFailed],
  ['session request', () => { replies[sessionPath] = [refusal(401, 'unauthenticated'), { body: { token: 'fixture-new' } }]; }, en.signIn.socialFailed],
])('a failed %s says so, and the next tap starts with a new nonce', async (_case, fail, message) => {
  fail();
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  expect(alerts()).toEqual([message]);
  expect(googleButton().disabled).toBe(false);
  await click(en.signIn.continueGoogle);
  expect(posts(noncePath)).toHaveLength(2);
  expect(session.token).toBe('fixture-new');
});

/** Holds one step of the attempt back. `answer` lets it arrive, `fail` lets it fail. */
const steps = {
  nonce: () => { const held = late<Response>(); replies[noncePath] = [held.promise]; return { ...held, answer: () => held.answer(json(attempt)) }; },
  dialog: () => { const held = late<string>(); mocks.dialog.mockReturnValue(held.promise); return { ...held, answer: () => held.answer('fixture-id-token') }; },
  token: () => { const held = late<Response>(); replies[tokenPath] = [held.promise]; return { ...held, answer: () => held.answer(json({ ticket: proof.ticket })) }; },
  session: () => { const held = late<Response>(); replies[sessionPath] = [held.promise]; return { ...held, answer: () => held.answer(json({ token: 'fixture-new' })) }; },
};
const stepNames = ['nonce', 'dialog', 'token', 'session'] as const;
const sentBy = () => [sent.filter(({ path }) => path !== '/v1/auth/social').length, mocks.dialog.mock.calls.length];

test.each(stepNames)('after going on another way a late %s answer leads nowhere', async (step) => {
  const held = steps[step]();
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  await focus(false);
  const before = sentBy();
  await held.answer();
  expect(sentBy()).toEqual(before);
  expect(session.token).toBeNull();
  expect(session.socialTicket).toBeUndefined();
  expect(mocks.storage.size).toBe(0);
  await focus(true);
  expect(googleButton().disabled).toBe(false);
  expect(alerts()).toEqual([]);
  expect(container.textContent).not.toContain(en.signIn.socialFinishing);
});

test.each(stepNames)('back on the start page the button works at once, and a late %s failure shows nothing', async (step) => {
  const held = steps[step]();
  await render(<Welcome />);
  await click(en.signIn.continueGoogle);
  await focus(false);
  await focus(true);
  expect(googleButton().disabled).toBe(false);
  await held.fail();
  expect(alerts()).toEqual([]);
});

// After the code

const signedInReply = () => { replies['/v1/auth/session'] = [{ body: { token: 'fixture-new' } }]; };

async function enterCode(ticket: boolean, onPhoneVerified?: () => void) {
  signedInReply();
  await render(null);
  await act(async () => {
    session.startPin('fixture@example.net', 0, 'email');
    if (ticket) session.setSocialTicket(proof);
  });
  await render(<Pin onPhoneVerified={onPhoneVerified} />);
  const input = container.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, '123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(en.signIn.verify);
}

const signedIn = () => {
  expect(session.token).toBe('fixture-new');
  expect(mocks.router.dismissTo.mock.calls).toEqual([['/']]);
};

test('without a ticket the right code signs in at once', async () => {
  await enterCode(false);
  signedIn();
  expect(container.textContent).not.toContain(en.signIn.socialAddTitle);
});

test('adding a phone number never asks about Google', async () => {
  const verified = vi.fn();
  await enterCode(true, verified);
  expect(verified).toHaveBeenCalledOnce();
  expect(container.textContent).not.toContain(en.signIn.socialAddTitle);
});

test('with a ticket the person is asked first, and Add Google sends it with the new session', async () => {
  replies[addPath] = [{ status: 204 }];
  await enterCode(true);
  expect(title()).toBe(en.signIn.socialAddTitle);
  expect(container.textContent).toContain(en.signIn.socialAddBody);
  expect(labels()).toEqual([en.signIn.socialAdd, en.signIn.socialAddSkip]);
  expect(session.token).toBeNull();
  expect(posts(addPath)).toEqual([]);
  await click(en.signIn.socialAdd);
  expect(posts(addPath)[0]).toMatchObject({ body: proof, headers: { Authorization: 'Bearer fixture-new' } });
  signedIn();
});

test.each<[string, () => Promise<unknown>]>([
  ['Not now', () => click(en.signIn.socialAddSkip)],
  ['Android’s Back', async () => { expect(await pressBack()).toBe(true); }],
])('%s sends nothing and signs in', async (_case, leave) => {
  await enterCode(true);
  await leave();
  expect(posts(addPath)).toEqual([]);
  signedIn();
  expect(session.socialTicket).toBeUndefined();
});

test.each([403, 409, 422])('a refusal (%i) says that Google was not added and only lets the person continue', async (status) => {
  replies[addPath] = [refusal(status, 'invalid_state')];
  await enterCode(true);
  await click(en.signIn.socialAdd);
  expect(alerts()).toEqual([en.signIn.socialAddFailed]);
  expect(labels()).toEqual([en.signIn.verify]);
  expect(session.token).toBeNull();
  await click(en.signIn.verify);
  signedIn();
});

test('a lost connection keeps both buttons, and the repeat sends the same key', async () => {
  replies[addPath] = ['lost', { status: 204 }];
  await enterCode(true);
  await click(en.signIn.socialAdd);
  expect(alerts()).toEqual([errorText('network_error')]);
  expect(labels()).toEqual([en.signIn.socialAdd, en.signIn.socialAddSkip]);
  await reconnect();
  await click(en.signIn.socialAdd);
  expect(keys(addPath)).toEqual([expect.any(String), keys(addPath)[0]]);
  signedIn();
});

test('while Google is being added both buttons are disabled and Back does nothing', async () => {
  replies[addPath] = ['never'];
  await enterCode(true);
  await click(en.signIn.socialAdd);
  expect(buttons().map((entry) => entry.disabled)).toEqual([true, true]);
  expect(await pressBack()).toBe(true);
  expect(session.token).toBeNull();
  expect(mocks.router.dismissTo).not.toHaveBeenCalled();
});

test('Back belongs to the page above when one lies over the question', async () => {
  await enterCode(true);
  await focus(false);
  expect(await pressBack()).toBe(false);
  expect(session.token).toBeNull();
});

test('a sign-in that cannot be stored says so and can be tried again', async () => {
  await enterCode(true);
  mocks.storageBroken = true;
  await click(en.signIn.socialAddSkip);
  expect(alerts()).toEqual([errorText('unknown')]);
  expect(session.token).toBeNull();
  mocks.storageBroken = false;
  await click(en.signIn.socialAddSkip);
  signedIn();
});

test('from Settings: a code that opened another account adds nothing, and Back still works', async () => {
  replies['/v1/me'] = [{ body: { id: 'me-2' } }];
  const onDone = vi.fn();
  await render(<AddGoogle token="fixture-new" ticket={proof} settings={{ account: 'me-1', onDone }} />);
  await click(en.signIn.socialAdd);
  expect(alerts()).toEqual([en.signIn.socialAddFailed]);
  expect(posts(addPath)).toEqual([]);
  expect(button(en.signIn.verify).disabled).toBe(false);
  expect(await pressBack()).toBe(true);
  expect(onDone).toHaveBeenCalledOnce();
  expect(session.token).toBeNull();
});
