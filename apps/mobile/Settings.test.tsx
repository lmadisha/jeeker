// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { socialProviders, type FetchLike } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import Settings from './app/settings';
import AccountDeletionGate from './src/AccountDeletionGate';
import { SessionProvider } from './src/session';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');
const mocks = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn(), canDismiss: () => true, dismissAll: vi.fn() },
  removePushDevices: vi.fn(),
  storage: new Map<string, string>(),
  files: new Map<string, string>(),
}));

vi.mock('expo-router', () => ({ useRouter: () => mocks.router, useFocusEffect() {} }));
// Without the native piece, as on an iPhone.
vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
vi.mock('./src/components/Select', () => ({ Select: () => null }));
vi.mock('expo-file-system', () => {
  class Directory {
    readonly path: string;
    constructor(...parts: string[]) { this.path = parts.join('/'); }
    get exists() { return this.paths().length > 0; }
    create() { /* In-memory directories are implicit. */ }
    delete() { for (const path of this.paths()) mocks.files.delete(path); }
    list() { return this.paths().map((path) => new File(path)); }
    private paths() { return [...mocks.files.keys()].filter((path) => path.startsWith(this.path + '/')); }
  }
  class File {
    readonly path: string;
    constructor(...parts: (string | Directory)[]) {
      this.path = parts.map((part) => typeof part === 'string' ? part : part.path).join('/');
    }
    get name() { return this.path.split('/').at(-1); }
    get exists() { return mocks.files.has(this.path); }
    create() { mocks.files.set(this.path, ''); }
    delete() { mocks.files.delete(this.path); }
    textSync() { return mocks.files.get(this.path) ?? ''; }
    writeSync(value: string) { mocks.files.set(this.path, value); }
  }
  return { Directory, File, Paths: { cache: 'cache', document: 'document' } };
});
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mocks.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mocks.storage.set(key, value); },
  deleteItemAsync: async (key: string) => { mocks.storage.delete(key); },
}));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/pushDevices', () => ({ usePushDevices: () => ({ removePushDevices: mocks.removePushDevices, pushPending: false }) }));
vi.mock('react-native', () => ({
  AppState: { currentState: 'background', addEventListener: () => ({ remove() {} }) },
  BackHandler: { addEventListener: () => ({ remove() {} }) },
  Image: () => null,
  Linking: {},
  Pressable: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Switch: () => null,
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('./src/components/ScreenState', () => ({
  LoadingState: () => null,
  NotAllowedState: () => null,
  RequestState: () => null,
}));
vi.mock('./src/BasicDetails', () => ({ default: () => null }));
vi.mock('./src/RoleChoice', () => ({ default: () => null }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children, live }: { children: ReactNode; live?: boolean }) => <p aria-live={live ? 'polite' : undefined}>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Field: () => <input />,
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

test('keeps an account with open bookings, resumes cleanup after restart and bypasses push removal', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const session = JSON.stringify({ token: 'erasure-session', scope: 'erasure-scope' });
  const cache = 'cache/jeeker-offline-reads-v1.json';
  const queued = 'document/jeeker-offline-writes-v1/erasure-scope/work.json';
  mocks.storage.set('session_token', session);
  mocks.files.set(queued, JSON.stringify({
    key: 'queued-key', target: 'application', kind: 'sendMessage', body: 'Queued message',
    state: 'waiting', addedAt: Date.now(),
  }));
  mocks.removePushDevices.mockRejectedValue(new Error('push unavailable'));
  const profile = {
    first_name: 'Demo', types: ['client'], permissions: { 'account.manage': 'own' },
    settings: { language: 'en', notifications: {} },
  };
  const result = (status: number, value: unknown) => ({ ok: status === 200, status, json: async () => value });
  const send = vi.fn<FetchLike>()
    .mockResolvedValueOnce(result(200, profile))
    .mockResolvedValueOnce(result(409, { error: { code: 'account_deletion_bookings_open' } }))
    .mockResolvedValueOnce(result(200, profile))
    .mockResolvedValueOnce(result(409, { error: { code: 'account_deletion_bookings_open' } }))
    .mockResolvedValueOnce(result(200, profile))
    .mockResolvedValueOnce(result(503, { error: { code: 'account_deletion_cleanup_pending' } }))
    .mockResolvedValueOnce(result(200, { deleted: true }));
  vi.stubGlobal('fetch', send);
  const t = en.settings.deletion;
  const container = document.createElement('div');
  let root = createRoot(container);
  const screen = () => <SessionProvider><AccountDeletionGate><Settings /></AccountDeletionGate></SessionProvider>;
  const button = (label: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === label)!;

  try {
    await act(() => root.render(screen()));
    await act(() => button(t.title).click());
    expect(container.textContent).toContain(t.irreversible);
    expect(send).toHaveBeenCalledOnce();
    await act(() => button(t.confirm).click());
    expect(container.textContent).toContain(t.states.blocked);
    expect(button(t.retry)).toBeUndefined();
    await act(() => button(t.bookings).click());
    expect(mocks.router.dismissAll).toHaveBeenCalledOnce();
    expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/bookings');
    expect(mocks.storage.get('session_token')).toBe(session);
    expect(mocks.files.has(cache)).toBe(true);
    expect(mocks.files.has(queued)).toBe(true);

    // Settings opens on top of Profile again, whatever page the tabs restarted on.
    await act(() => button(t.title).click());
    await act(() => button(t.confirm).click());
    await act(() => button(en.settings.back).click());
    expect(mocks.router.replace).toHaveBeenLastCalledWith('/profile');
    expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith('/settings');

    await act(() => button(t.title).click());
    await act(() => button(t.confirm).click());
    expect(container.textContent).toContain(t.states.pending);

    await act(() => root.unmount());
    root = createRoot(container);
    await act(() => root.render(screen()));
    expect(container.textContent).toContain(t.states.pending);
    expect(send).toHaveBeenCalledTimes(6);
    await act(() => button(t.retry).click());
    expect(send.mock.calls[5]).toEqual(send.mock.calls[6]);
    expect(container.textContent).toContain(t.states.complete);
    expect(mocks.storage.has('session_token')).toBe(false);
    expect(mocks.files.has(cache)).toBe(false);
    expect(mocks.files.has(queued)).toBe(false);
    expect(mocks.removePushDevices).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('Sign out is there once while the settings load, when they cannot be loaded and when they can', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.storage.set('session_token', JSON.stringify({ token: 'session', scope: 'scope' }));
  mocks.files.clear();
  const profile = { first_name: 'Demo', types: ['client'], permissions: { 'account.manage': 'own' }, settings: { language: 'en', notifications: {} } };
  for (const answer of [
    () => new Promise<never>(() => {}),
    async () => ({ ok: false, status: 500, json: async () => ({ error: { code: 'unknown' } }) }),
    async () => ({ ok: true, status: 200, json: async () => profile }),
  ]) {
    vi.stubGlobal('fetch', vi.fn<FetchLike>(answer));
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(() => root.render(<SessionProvider><Settings /></SessionProvider>));
      expect([...container.querySelectorAll('button')].filter((item) => item.textContent === en.signIn.signOut)).toHaveLength(1);
    } finally {
      await act(() => root.unmount());
    }
  }
});

const t = en.settings.google;
const full = {
  first_name: 'Demo', types: ['client'], permissions: { 'account.manage': 'own' }, settings: { language: 'en', notifications: {} },
  phone: '+27820000000', email: 'me@example.net', email_verified: true,
};

async function open(me: object) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.storage.set('session_token', JSON.stringify({ token: 'session', scope: 'scope' }));
  mocks.files.clear();
  const requests: { path: string; method: string; key?: string }[] = [];
  const answers: 'lost'[] = [];
  /** Without an account the next read of it gets no answer. */
  const state: { me?: object } = { me };
  vi.stubGlobal('fetch', async (url: string, init: { method: string; headers: Record<string, string> }) => {
    const path = url.slice(url.indexOf('/v1/'));
    requests.push({ path, method: init.method, key: init.headers['Idempotency-Key'] });
    if (init.method === 'DELETE') {
      if (answers.shift()) throw new TypeError('lost');
      return { ok: true, status: 204, json: async () => { throw new SyntaxError(); } };
    }
    if (path === '/v1/me' && !state.me) throw new TypeError('lost');
    return { ok: true, status: 200, json: async () => state.me };
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => root.render(<SessionProvider><Settings /></SessionProvider>));
  const button = (label: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  return {
    container, requests, answers, state, button,
    click: (label: string) => act(async () => { button(label)!.click(); }),
    deletes: () => requests.filter(({ method }) => method === 'DELETE'),
    close: async () => { await act(() => root.unmount()); vi.unstubAllGlobals(); },
  };
}

test.each<[string, string[] | undefined, boolean]>([
  ['Google on the account', ['google'], true],
  ['no way added', [], false],
  ['no list of ways', undefined, false],
])('the Google section with %s', async (_case, social_providers, shown) => {
  const page = await open({ ...full, social_providers });
  expect(page.container.textContent!.includes(t.on)).toBe(shown);
  expect(!!page.button(t.remove)).toBe(shown);
  expect(page.container.textContent!.includes('Google')).toBe(shown);
  // Without the native piece the app cannot add Google, so it never asks whether Google is offered.
  expect(page.requests.map(({ path }) => path)).toEqual(['/v1/me']);
  await page.close();
});

test.each([
  ['the phone number alone', { email: null, email_verified: false }, t.codeTo.replace('{target}', '+27820000000')],
  ['the address alone', { phone: null }, t.codeTo.replace('{target}', 'me@example.net')],
  ['no address that is not confirmed', { email_verified: false }, t.codeTo.replace('{target}', '+27820000000')],
  ['both', {}, t.codeToBoth.replace('{phone}', '+27820000000').replace('{email}', 'me@example.net')],
])('the question about Google names %s, and Keep Google sends nothing', async (_case, change, sentence) => {
  const page = await open({ ...full, ...change, social_providers: ['google'] });
  await page.click(t.remove);
  expect(page.container.querySelector('h1')!.textContent).toBe(t.confirmTitle);
  expect([...page.container.querySelectorAll('p')].map((item) => item.textContent).filter(Boolean)).toEqual([sentence, t.devices]);
  await page.click(t.keep);
  expect(page.deletes()).toEqual([]);
  expect(page.container.textContent).toContain(t.on);
  await page.close();
});

test.each<[string, string[] | undefined, string | undefined]>([
  ['gone all the same', [], t.removed],
  ['still there', ['google'], t.on],
  ['no answer again, so the saved copy says nothing about Google', undefined, undefined],
])('Keep Google after a lost answer reads the account again: %s', async (_case, social_providers, shown) => {
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  page.answers.push('lost');
  page.state.me = social_providers && { ...full, social_providers };
  await page.click(t.remove);
  await page.click(t.keep);
  expect(page.container.textContent).toContain(full.email);
  expect([t.on, t.removed].filter((line) => page.container.textContent!.includes(line))).toEqual(shown ? [shown] : []);
  await page.close();
});

test('Google was removed and is added again elsewhere: the next look at the account takes the message away', async () => {
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  page.state.me = { ...full, social_providers: [] };
  await page.click(t.remove);
  expect(page.container.textContent).toContain(t.removed);
  page.state.me = { ...full, social_providers: ['google'] };
  await page.click(en.email.change);
  await page.click(en.settings.back);
  expect(page.container.textContent).toContain(t.on);
  expect(page.container.textContent).not.toContain(t.removed);
  // And it stays away while the account is read the next time.
  await page.click(en.email.change);
  page.state.me = new Promise(() => {});
  await page.click(en.settings.back);
  expect(page.button(t.remove)).toBeUndefined();
  expect(page.container.textContent).not.toContain(t.removed);
  await page.close();
});

test('Google is removed with one request, also after a lost answer with the same key', async () => {
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  // The API removes Google, only its answer gets lost.
  page.answers.push('lost');
  page.state.me = { ...full, social_providers: [] };
  await page.click(t.remove);
  expect(page.container.textContent).toContain(en.errors.network_error);
  // Without a connection the button waits until the API answers again.
  expect(page.button(t.remove)!.disabled).toBe(true);
  await act(async () => { await socialProviders({ baseUrl: 'https://api.example.test' }); });
  await page.click(t.remove);
  expect(page.deletes().map(({ path }) => path)).toEqual(['/v1/me/social/google', '/v1/me/social/google']);
  expect(page.deletes()[0]!.key).toBe(page.deletes()[1]!.key);
  expect(page.container.querySelector('[aria-live=polite]')!.textContent).toBe(t.removed);
  expect(page.container.textContent).not.toContain(t.on);
  expect(page.button(t.remove)).toBeUndefined();
  await page.close();
});
