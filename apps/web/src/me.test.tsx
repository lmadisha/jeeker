// @vitest-environment jsdom

import { ApiError, getMe, listNotifications } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { NOTIFICATIONS_POLL_SECONDS, type MeResponse, type UserType } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { MeProvider, useMe } from './me';
import { SessionProvider, useSession } from './session';
import Home from './Home';
import { readSide, writeSide, writeToken } from './token-storage';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), getMe: vi.fn(), listNotifications: vi.fn(),
}));
const { router, path } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, path: { value: '/' } }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => path.value }));
vi.mock('./useChatVisible', () => ({ useChatVisible: () => true }));

const account = (types: UserType[], extra: Partial<MeResponse> = {}): MeResponse => ({
  id: 'user', types, level: 1, admin_level: null, suspended: false, details_complete: true, permissions: {},
  first_name: 'Lebo', photo_url: null, email: 'lebo@example.test', email_verified: true, phone: null, pendingEmail: null,
  ...extra,
});
const page = { notifications: [], unread: 0, next_cursor: null };

let root: Root;
let container: HTMLElement;
let seen: ReturnType<typeof useMe> & { session: ReturnType<typeof useSession> };

function Probe() {
  seen = { ...useMe(), session: useSession() };
  return null;
}
const mount = (children?: ReactNode) => act(async () => root.render(
  <SessionProvider><MeProvider><Probe />{children}</MeProvider></SessionProvider>,
));
const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLL_SECONDS * 1000); });

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.mocked(getMe).mockReset().mockResolvedValue(account(['worker']));
  vi.mocked(listNotifications).mockReset().mockResolvedValue(page);
  router.replace.mockClear();
  path.value = '/';
  writeToken('first');
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('two callers of reload at the same time cause one request', async () => {
  await mount();
  vi.mocked(getMe).mockClear();
  await act(async () => { await Promise.all([seen.reload(), seen.reload()]); });
  expect(getMe).toHaveBeenCalledOnce();
});

test('a 401 signs out and forgets the side', async () => {
  writeSide('client');
  vi.mocked(getMe).mockRejectedValue(new ApiError(401, 'unauthenticated', 'no'));
  await mount();
  expect(seen.session.token).toBeNull();
  expect(seen.side).toBeUndefined();
  expect(readSide()).toBeUndefined();
});

test('signing in over an ended session remembers nothing', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client', 'worker']));
  await mount();
  act(() => seen.setSide('client'));
  vi.mocked(getMe).mockReturnValue(new Promise(() => {}));
  await act(async () => seen.session.signIn('second'));
  expect(readSide()).toBeUndefined();
  expect(seen.side).toBeUndefined();
});

test('a late answer for the first person does not reach the second', async () => {
  let answerFirst!: (me: MeResponse) => void;
  vi.mocked(getMe).mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }))
    .mockResolvedValue(account(['worker'], { first_name: 'Second' }));
  await mount();
  await act(async () => seen.session.signIn('second'));
  await act(async () => answerFirst(account(['client'], { first_name: 'First' })));
  expect(seen.me?.first_name).toBe('Second');
  expect(readSide()).toBe('worker');
});

test('the poll loads an account that could not be loaded', async () => {
  vi.mocked(getMe).mockRejectedValueOnce(new ApiError(0, 'network_error', 'offline'));
  await mount();
  expect(seen.me).toBeUndefined();
  await poll();
  expect(seen.me?.first_name).toBe('Lebo');
});

test('a suspension refused on the poll reloads the account, and a network error changes nothing', async () => {
  await mount();
  vi.mocked(getMe).mockClear().mockResolvedValue(account(['worker'], { suspended: true }));
  vi.mocked(listNotifications).mockRejectedValueOnce(new ApiError(0, 'network_error', 'offline'))
    .mockRejectedValue(new ApiError(403, 'account_suspended', 'no'));
  await poll();
  expect(getMe).not.toHaveBeenCalled();
  expect(seen.me?.suspended).toBe(false);
  await poll();
  expect(seen.me?.suspended).toBe(true);
});

test('the remembered side is used before the account, then corrected', async () => {
  writeSide('client');
  let answer!: (me: MeResponse) => void;
  vi.mocked(getMe).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  await mount();
  expect(seen.side).toBe('client');
  await act(async () => answer(account(['worker'])));
  expect(seen.side).toBe('worker');
  expect(readSide()).toBe('worker');
});

test.each([
  ['a worker', ['worker'], undefined, '/for-you'],
  ['a client', ['client'], undefined, '/jobs'],
  ['both with client remembered', ['client', 'worker'], 'client', '/jobs'],
] as const)('/ opens the first screen for %s, with one request each', async (_, types, remembered, href) => {
  if (remembered) writeSide(remembered);
  vi.mocked(getMe).mockResolvedValue(account([...types]));
  await mount(<Home />);
  expect(router.replace).toHaveBeenCalledExactlyOnceWith(href);
  expect(container.querySelectorAll('button')).toHaveLength(0);
  expect(getMe).toHaveBeenCalledOnce();
  expect(listNotifications).toHaveBeenCalledOnce();
});

test('/ after role choice acts on a fresh account, not the stored one', async () => {
  vi.mocked(getMe).mockResolvedValue(account([], { details_complete: false }));
  await mount();
  vi.mocked(getMe).mockResolvedValue(account(['client'], { details_complete: false }));
  await mount(<Home />);
  expect(router.replace).toHaveBeenCalledExactlyOnceWith('/basic-details');
});

test('/ with an account that cannot be loaded offers a retry, Help and Sign out', async () => {
  vi.mocked(getMe).mockRejectedValue(new ApiError(0, 'network_error', 'offline'));
  await mount(<Home />);
  expect([...container.querySelectorAll('button')].map((b) => b.textContent))
    .toEqual([en.signIn.verify, 'Help', 'Sign out']);
});
