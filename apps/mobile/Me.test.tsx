// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, getMe, listNotifications, markNotificationsRead } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { MeResponse } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { MeProvider, PageGuard, useMe } from './src/me';
import Notifications from './src/Notifications';
import { SessionProvider, useSession } from './src/session';
import SignedIn from './src/signin/SignedIn';
import { usePushNavigation } from './src/usePushNavigation';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({
  path: '/',
  storage: new Map<string, string>(),
  appState: { current: 'active', listeners: new Set<(state: string) => void>() },
  router: { push: vi.fn(), replace: vi.fn(), navigate: vi.fn(), dismissTo: vi.fn(), dismissAll: vi.fn(), canDismiss: vi.fn(() => true) },
  removePushDevices: vi.fn(),
  lastTap: null as unknown,
}));

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  getMe: vi.fn(), listNotifications: vi.fn(), markNotificationsRead: vi.fn(),
}));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    Link: ({ children }: { children: ReactNode }) => children,
    useRouter: () => mocks.router,
    usePathname: () => mocks.path,
    useFocusEffect: (callback: () => void | (() => void)) => { useEffect(() => callback(), [callback]); },
  };
});
vi.mock('expo-constants', () => ({ default: {}, ExecutionEnvironment: { StoreClient: 'storeClient' } }));
vi.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove() {} }),
  getLastNotificationResponseAsync: async () => mocks.lastTap,
}));
vi.mock('expo-file-system', () => ({
  Directory: class { exists = false; list() { return []; } create() {} delete() {} },
  File: class { exists = false; create() {} delete() {} textSync() { return ''; } writeSync() {} },
  Paths: { cache: 'cache', document: 'document' },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mocks.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mocks.storage.set(key, value); },
  deleteItemAsync: async (key: string) => { mocks.storage.delete(key); },
}));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/connectivity', () => ({ useOffline: () => false }));
vi.mock('./src/pushDevices', () => ({ usePushDevices: () => ({ removePushDevices: mocks.removePushDevices, pushPending: false }) }));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return mocks.appState.current; },
    addEventListener: (event: string, listener: (state: string) => void) => {
      if (event === 'change') mocks.appState.listeners.add(listener);
      return { remove: () => { mocks.appState.listeners.delete(listener); } };
    },
  },
  FlatList: () => null,
  Pressable: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

const account = (change: Partial<MeResponse> = {}) => ({
  id: 'a', types: ['worker'], details_complete: true, email: 'a@example.test', suspended: false, permissions: {}, ...change,
}) as MeResponse;
const refusal = (status: number, code: string) => new ApiError(status, code, code);
const stored = (token: string) => JSON.stringify({ token, scope: `${token}-scope` });
const bookingTap = { notification: { request: { content: { data: { path: '/bookings/b' } } } } };

let me: ReturnType<typeof useMe>;
let session: ReturnType<typeof useSession>;
let seen: string[];
let view: HTMLElement;
let root: ReturnType<typeof createRoot>;

function Probe() {
  me = useMe();
  session = useSession();
  seen.push(`${session.token}:${me.me?.id}:${me.side}`);
  return null;
}
function Push() {
  usePushNavigation();
  return null;
}
/** `/` as the app shows it: the signed-in landing while there is a session. */
function Start() {
  return useSession().token ? <SignedIn /> : null;
}

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
const appState = (state: string) => act(async () => {
  mocks.appState.current = state;
  for (const listener of mocks.appState.listeners) listener(state);
});
async function render(children?: ReactNode) {
  await act(async () => root.render(<SessionProvider><MeProvider><Probe />{children}</MeProvider></SessionProvider>));
  await settle();
}
const button = (label: string) => [...view.querySelectorAll('button')].find((item) => item.textContent === label)!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.path = '/';
  mocks.lastTap = null;
  mocks.appState.current = 'active';
  mocks.storage.clear();
  mocks.storage.set('session_token', stored('first'));
  mocks.removePushDevices.mockResolvedValue(true);
  vi.mocked(getMe).mockReset().mockResolvedValue(account());
  vi.mocked(listNotifications).mockReset().mockResolvedValue({ notifications: [], unread: 2, next_cursor: null });
  vi.mocked(markNotificationsRead).mockResolvedValue(undefined as never);
  seen = [];
  view = document.createElement('div');
  root = createRoot(view);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('two callers of reload share one request, and the poll reads the count', async () => {
  await render();
  expect(getMe).toHaveBeenCalledTimes(1);
  expect(me.unread).toBe(2);
  await act(async () => { await Promise.all([me.reload(), me.reload()]); });
  expect(getMe).toHaveBeenCalledTimes(2);
});

test('a 401 signs out and forgets the side', async () => {
  mocks.storage.set('menu_side', 'client');
  vi.mocked(getMe).mockRejectedValue(refusal(401, 'unauthenticated'));
  await render();
  expect(session.token).toBeNull();
  expect(mocks.storage.has('menu_side')).toBe(false);
  expect(me.side).toBeUndefined();
});

test('signing in over a session that never signed out starts with nothing remembered', async () => {
  mocks.storage.set('menu_side', 'client');
  vi.mocked(getMe).mockResolvedValue(account({ types: ['client', 'worker'] }));
  await render();
  expect(me.side).toBe('client');
  vi.mocked(getMe).mockReturnValue(new Promise(() => {}));
  seen = [];
  await act(async () => { await session.signIn('second'); });
  await settle();
  // Not for one render does the second session see the first one's account or side.
  expect(seen.filter((line) => line.startsWith('second:')).every((line) => line === 'second:undefined:undefined')).toBe(true);
  expect(mocks.storage.has('menu_side')).toBe(false);
  expect(me.unread).toBe(2);
});

test('an account request of an earlier session is dropped', async () => {
  let answer!: (value: MeResponse) => void;
  vi.mocked(getMe).mockReturnValueOnce(new Promise((done) => { answer = done; }))
    .mockResolvedValue(account({ id: 'second' }));
  await render();
  const first = me.reload();
  await act(async () => { await session.signIn('second'); });
  await settle();
  await act(async () => answer(account({ id: 'first' })));
  await expect(first).resolves.toBeUndefined();
  expect(me.me?.id).toBe('second');
});

test('an account that cannot be loaded is tried again by the next poll', async () => {
  vi.mocked(getMe).mockRejectedValueOnce(refusal(0, 'network_error'));
  await render();
  expect(me.me).toBeUndefined();
  await poll();
  expect(me.me?.id).toBe('a');
});

test('a refused poll reloads the account, and a network error changes nothing', async () => {
  await render();
  vi.mocked(listNotifications).mockRejectedValueOnce(refusal(0, 'network_error'));
  await poll();
  expect(getMe).toHaveBeenCalledTimes(1);
  vi.mocked(listNotifications).mockRejectedValueOnce(refusal(403, 'account_suspended'));
  vi.mocked(getMe).mockResolvedValue(account({ suspended: true }));
  await poll();
  expect(me.me?.suspended).toBe(true);
});

test('the poll stops in the background and runs at once on return', async () => {
  await render();
  await appState('background');
  vi.mocked(listNotifications).mockClear();
  await poll();
  expect(listNotifications).not.toHaveBeenCalled();
  await appState('active');
  expect(listNotifications).toHaveBeenCalledTimes(1);
});

test('the remembered side shows before the account and is corrected by it', async () => {
  mocks.storage.set('menu_side', 'client');
  let answer!: (value: MeResponse) => void;
  vi.mocked(getMe).mockReturnValue(new Promise((done) => { answer = done; }));
  await render();
  expect(me.side).toBe('client');
  await act(async () => answer(account()));
  expect(me.side).toBe('worker');
  expect(mocks.storage.get('menu_side')).toBe('worker');
});

test('a page of one side switches the side', async () => {
  vi.mocked(getMe).mockResolvedValue(account({ types: ['client', 'worker'] }));
  mocks.path = '/for-you';
  await render();
  expect(me.side).toBe('worker');
  mocks.path = '/jobs/5/applicants';
  await render();
  expect(me.side).toBe('client');
  expect(mocks.storage.get('menu_side')).toBe('client');
  mocks.path = '/for-you';
  await render();
  expect(me.side).toBe('worker');
});

test.each([
  ['a worker', ['worker'], undefined, '/for-you'],
  ['a client', ['client'], undefined, '/jobs'],
  ['both with the client side remembered', ['client', 'worker'], 'client', '/jobs'],
] as const)('/ opens the first screen of %s, with one request each', async (_, types, remembered, screen) => {
  if (remembered) mocks.storage.set('menu_side', remembered);
  vi.mocked(getMe).mockResolvedValue(account({ types: [...types] }));
  await render(<Start />);
  expect(mocks.router.dismissTo).toHaveBeenCalledExactlyOnceWith(screen);
  expect(getMe).toHaveBeenCalledTimes(1);
  expect(listNotifications).toHaveBeenCalledTimes(1);
  expect(view.querySelector('button')).toBeNull();
});

test('/ after role choice goes on from a fresh account, not the stored one', async () => {
  vi.mocked(getMe).mockResolvedValueOnce(account({ types: [] }));
  await render();
  expect(me.me?.types).toEqual([]);
  vi.mocked(getMe).mockResolvedValue(account({ types: ['client'], details_complete: false }));
  await render(<Start />);
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/basic-details');
});

test('a suspended account sees one button, Sign out', async () => {
  vi.mocked(getMe).mockResolvedValue(account({ suspended: true }));
  await render(<main><Start /></main>);
  expect(view.textContent).toContain(en.accountSuspended.title);
  expect([...view.querySelectorAll('button')].map((item) => item.textContent)).toEqual([en.signIn.signOut]);
});

test('an account that cannot be loaded offers Try again, Help and Sign out', async () => {
  vi.mocked(getMe).mockRejectedValue(refusal(0, 'network_error'));
  await render(<Start />);
  expect([...view.querySelectorAll('button')].map((item) => item.textContent))
    .toEqual([en.signIn.verify, en.help.title, en.signIn.signOut]);
});

test('a failed sign-out shows the error and stays', async () => {
  vi.mocked(getMe).mockResolvedValue(account({ suspended: true }));
  mocks.removePushDevices.mockRejectedValue(new Error('push unavailable'));
  await render(<Start />);
  await act(async () => button(en.signIn.signOut).click());
  expect(view.textContent).toContain(en.push.signOutFailed);
  expect(session.token).toBe('first');
  expect(mocks.router.replace).not.toHaveBeenCalled();
});

test('a sign-out refused for too many changes asks to wait and stays', async () => {
  vi.mocked(getMe).mockResolvedValue(account({ suspended: true }));
  mocks.removePushDevices.mockRejectedValue(refusal(429, 'rate_limited'));
  await render(<Start />);
  await act(async () => button(en.signIn.signOut).click());
  expect(view.textContent).toContain(en.errors.rate_limited);
  expect(session.token).toBe('first');
});

test('a 401 whose sign-out fails says so', async () => {
  vi.mocked(getMe).mockRejectedValue(refusal(401, 'unauthenticated'));
  mocks.removePushDevices.mockRejectedValue(new Error('push unavailable'));
  await render(<Start />);
  expect(view.textContent).toContain(en.push.signOutFailed);
});

test('a suspension on a booking clears the stack and opens /', async () => {
  mocks.path = '/bookings/b';
  await render(<PageGuard />);
  expect(mocks.router.replace).not.toHaveBeenCalled();
  vi.mocked(listNotifications).mockRejectedValue(refusal(403, 'account_suspended'));
  vi.mocked(getMe).mockResolvedValue(account({ suspended: true }));
  await poll();
  expect(mocks.router.dismissAll).toHaveBeenCalledOnce();
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/');
});

test('an ended session on a booking clears the stack and opens /', async () => {
  mocks.path = '/bookings/b';
  await render(<PageGuard />);
  vi.mocked(listNotifications).mockRejectedValue(refusal(401, 'unauthenticated'));
  vi.mocked(getMe).mockRejectedValue(refusal(401, 'unauthenticated'));
  await poll();
  expect(session.token).toBeNull();
  expect(mocks.router.dismissAll).toHaveBeenCalledOnce();
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/');
});

test('a tap that started the app opens its page after / has handed over', async () => {
  mocks.lastTap = bookingTap;
  await render(<Push />);
  expect(mocks.router.push).not.toHaveBeenCalled();
  mocks.path = '/for-you';
  await render(<Push />);
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith('/bookings/b');
});

test.each([
  ['a suspended account', () => vi.mocked(getMe).mockResolvedValue(account({ suspended: true }))],
  ['an unfinished account', () => vi.mocked(getMe).mockResolvedValue(account({ email: null }))],
  ['nobody signed in', () => mocks.storage.delete('session_token')],
])('a tap that started the app is forgotten for %s', async (_, arrange) => {
  arrange();
  mocks.lastTap = bookingTap;
  await render(<Push />);
  mocks.storage.set('session_token', stored('first'));
  vi.mocked(getMe).mockResolvedValue(account());
  await act(async () => { await session.signIn('later'); });
  mocks.path = '/for-you';
  await render(<Push />);
  expect(mocks.router.push).not.toHaveBeenCalled();
});

test('marking all notifications as read reads the count again', async () => {
  vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread: 2, next_cursor: null });
  await render(<Notifications />);
  vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread: 0, next_cursor: null });
  await act(async () => button(en.notifications.markAll).click());
  expect(me.unread).toBe(0);
});
