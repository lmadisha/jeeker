// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getMe, listNotifications } from '@jeeker/api-client';
import { breakpoint } from '@jeeker/design-tokens';
import type { MeResponse, UserType } from '@jeeker/shared';
import { getAllByRole } from '@testing-library/dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import AppShell from './AppShell';
import { MeProvider } from './me';
import { SessionProvider } from './session';
import { SESSION_TOKEN_KEY, writeSide, writeToken } from './token-storage';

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

let root: Root;
let container: HTMLElement;
const mount = () => act(async () => root.render(
  <SessionProvider><MeProvider><AppShell><input aria-label="field" /></AppShell></MeProvider></SessionProvider>,
));
async function open(pathname: string, me = account(['worker']), unread = 0) {
  path.value = pathname;
  vi.mocked(getMe).mockResolvedValue(me);
  vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread, next_cursor: null });
  await mount();
}
const nav = () => container.querySelector('nav');
const links = () => [...nav()!.querySelectorAll('a')];
const current = () => links().filter((a) => a.hasAttribute('aria-current'))
  .map((a) => [a.getAttribute('href'), a.getAttribute('aria-current'), a.closest('li')!.className]);

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getMe).mockReset();
  vi.mocked(listNotifications).mockReset();
  router.replace.mockClear();
  writeToken('session');
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

test('a worker on For you has one named landmark with seven links and one current page', async () => {
  await open('/for-you');
  const landmarks = getAllByRole(container, 'navigation');
  expect(landmarks).toHaveLength(1);
  expect(landmarks[0]!.getAttribute('aria-label')).toBe('Main menu');
  expect(links()).toHaveLength(7);
  expect(current()).toEqual([['/for-you', 'page', '']]);
  expect(container.querySelector('a[href="/post-job"]')).toBeNull();
  expect(container.textContent).toContain('Finding work');
});

test('the unread count names the Notifications link', async () => {
  await open('/for-you', account(['worker']), 120);
  const link = nav()!.querySelector('a[href="/notifications"]')!;
  expect(link.getAttribute('aria-label')).toBe('Notifications, 120 unread');
  expect(link.textContent).toContain('99+');
});

test('on Earnings the phone marks Profile and the wider menu marks Earnings', async () => {
  await open('/earnings');
  expect(current()).toEqual([
    ['/earnings', 'page', 'jk-wide'],
    ['/profile', 'true', 'jk-narrow'],
  ]);
  expect(links().filter((a) => a.getAttribute('href') === '/profile')).toHaveLength(2);
});

test('a client under Payments has it marked and can post a job, except on Post a job', async () => {
  await open('/payments/7', account(['client']));
  expect(current()).toEqual([['/payments', 'true', '']]);
  expect(container.querySelector('a[href="/post-job"]')!.textContent).toBe('Post a job');
  path.value = '/post-job';
  await mount();
  expect(container.querySelector('a[href="/post-job"]')).toBeNull();
});

test.each([
  ['signed out', '/help', account(['worker'])],
  ['suspended', '/bookings', account(['worker'], { suspended: true })],
  ['on ID verification', '/verify-id', account(['worker'])],
  ['on payment waiting', '/bookings/5/payment', account(['client'])],
])('there is no menu %s, and the page still renders', async (name, pathname, me) => {
  writeSide('worker');
  if (name === 'signed out') localStorage.removeItem(SESSION_TOKEN_KEY);
  await open(pathname, me);
  expect(nav()).toBeNull();
  expect(container.querySelector('input')).not.toBeNull();
});

test('the page is not mounted again when the menu appears', async () => {
  let answer!: (me: MeResponse) => void;
  path.value = '/bookings';
  vi.mocked(getMe).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread: 0, next_cursor: null });
  await mount();
  expect(nav()).toBeNull();
  container.querySelector('input')!.value = 'kept';
  await act(async () => answer(account(['worker'])));
  expect(nav()).not.toBeNull();
  expect(container.querySelector('input')!.value).toBe('kept');
});

test('an unfinished account on a page that needs one goes to /', async () => {
  await open('/bookings', account(['worker'], { email: null }));
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(nav()).toBeNull();
});

test('a sign-out in another tab leaves a page that needs an account', async () => {
  await open('/profile');
  // Nothing moved while the session was still being read.
  expect(router.replace).not.toHaveBeenCalled();
  localStorage.removeItem(SESSION_TOKEN_KEY);
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: SESSION_TOKEN_KEY })); });
  expect(router.replace).toHaveBeenCalledWith('/');
});

test('signed out, Help stays open', async () => {
  localStorage.removeItem(SESSION_TOKEN_KEY);
  await open('/help');
  expect(router.replace).not.toHaveBeenCalled();
  expect(nav()).toBeNull();
});

test('someone who is both can switch sides, and someone with one side cannot', async () => {
  await open('/for-you', account(['client', 'worker']));
  const switchLink = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Switch to hiring');
  expect(switchLink!.getAttribute('href')).toBe('/jobs');
  path.value = '/jobs';
  await mount();
  expect([...container.querySelectorAll('a')].find((a) => a.textContent === 'Switch to finding work')!.getAttribute('href')).toBe('/for-you');

  await act(async () => root.unmount());
  root = createRoot(container);
  await open('/for-you');
  expect(container.textContent).not.toContain('Switch to');
});

test('the skip link comes first and its target exists', async () => {
  await open('/for-you');
  const first = container.querySelector('a')!;
  expect(first.textContent).toBe('Skip to content');
  expect(container.querySelector(first.getAttribute('href')!)!.querySelector('input')).not.toBeNull();
});

test('the widths in the stylesheet are the breakpoints', () => {
  const css = readFileSync(join(__dirname, 'app-shell.css'), 'utf8');
  const widths = [...css.matchAll(/(?:min|max)-width:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  expect(new Set(widths)).toEqual(new Set([breakpoint.md, breakpoint.lg]));
});
