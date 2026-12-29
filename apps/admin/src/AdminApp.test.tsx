// @vitest-environment jsdom

import { errorText } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const me = {
  id: 'staff',
  first_name: 'Demi',
  admin_level: 'support',
  suspended: false,
};
const queues = { jobsInReview: 2, openDisputes: 1, pendingVerifications: 1, openReports: 3 };
const api = vi.fn<typeof fetch>();
const storageKey = 'jeeker-admin-session';
let container: HTMLDivElement;
let root: Root;

const reply = (status: number, body?: unknown) =>
  Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }));

beforeEach(() => {
  api.mockReset();
  sessionStorage.clear();
  vi.stubGlobal('fetch', api);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function enter(type: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`[autocomplete="${type}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function signIn() {
  await act(async () => root.render(<AdminApp />));
  await act(async () => enter('tel', '0000000003'));
  await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await act(async () => enter('one-time-code', '123456'));
  await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}

async function click(label: string) {
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === label)!.click());
}

test.each([{ admin_level: null }, { suspended: true }])('discards the token and refuses entry for %j', async (override) => {
  api.mockImplementationOnce(() => reply(204)).mockImplementationOnce(() => reply(200, { token: 'session' }))
    .mockImplementationOnce(() => reply(200, { ...me, ...override }));
  await signIn();
  expect(api.mock.calls.map(([url]) => url)).toEqual(['/v1/auth/pin', '/v1/auth/session', '/v1/me']);
  expect(JSON.parse(String(api.mock.calls[0]?.[1]?.body))).toEqual({ phone: '+27000000003' });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('This console is for Jeeker staff only');
  expect(sessionStorage.getItem(storageKey)).toBeNull();
});

test('shows only queue counts and staff identity, then clears the tab session on sign-out', async () => {
  api.mockImplementationOnce(() => reply(204)).mockImplementationOnce(() => reply(200, { token: 'session' }))
    .mockImplementationOnce(() => reply(200, me)).mockImplementationOnce(() => reply(200, { queues }));
  await signIn();
  expect(api.mock.calls[3]).toEqual(['/v1/admin/overview', {
    method: 'GET', headers: { Authorization: 'Bearer session' },
  }]);
  expect(container.textContent).toContain('Demi');
  expect(container.textContent).toContain('Support');
  expect([...container.querySelectorAll('dd')].map((item) => item.textContent)).toEqual(['2', '1', '1', '3']);
  expect(sessionStorage.getItem(storageKey)).toBe('session');
  await click('Sign out');
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(container.querySelector('input[type="tel"]')).toBeTruthy();
});

test('revalidates a tab session and allows retry after both server and network errors', async () => {
  sessionStorage.setItem(storageKey, 'session');
  let complete!: (response: Response) => void;
  api.mockImplementationOnce(() => reply(200, me))
    .mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }))
    .mockRejectedValueOnce(new TypeError('Network'))
    .mockImplementationOnce(() => reply(200, { queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0, openReports: 0 } }));
  await act(async () => root.render(<AdminApp />));
  expect(container.textContent).toContain('Loading queues');
  await act(async () => complete(new Response(null, { status: 500 })));
  expect(container.textContent).toContain('Request failed.');
  await click('Try again');
  expect(container.textContent).toContain('Could not connect. Check your connection and try again.');
  await click('Try again');
  expect(container.textContent).toContain('No items are waiting');
  expect([...container.querySelectorAll('dd')].map((item) => item.textContent)).toEqual(['0', '0', '0', '0']);
});

test.each([
  ['finance', 2, ['0', '0', '0', '0', 'No payment check has run yet.', '2'], true],
  ['finance', 0, ['0', '0', '0', '0', 'No payment check has run yet.', '0'], false],
  ['support', undefined, ['0', '0', '0', '0'], false],
])('the failed payments tile of %s with %s waiting', async (level, failedPayments, numbers, alerted) => {
  sessionStorage.setItem(storageKey, 'session');
  api.mockImplementationOnce(() => reply(200, { ...me, admin_level: level })).mockImplementationOnce(() => reply(200, {
    queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0, openReports: 0 },
    ...(level === 'finance' && { paymentAlerts: null, failedPayments }),
  }));
  await act(async () => root.render(<AdminApp />));
  expect([...container.querySelectorAll('dd')].map((item) => item.textContent)).toEqual(numbers);
  expect(container.textContent?.includes('Failed payments')).toBe(failedPayments !== undefined);
  expect(container.querySelector('dd[role=alert]') !== null).toBe(alerted);
  expect(container.textContent?.includes('No items are waiting')).toBe(!failedPayments);
});

test('clears an expired tab session and returns to sign-in', async () => {
  sessionStorage.setItem(storageKey, 'session');
  api.mockImplementationOnce(() => reply(401, { error: { code: 'unauthenticated' } }));
  await act(async () => root.render(<AdminApp />));
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(container.querySelector('input[type="tel"]')).toBeTruthy();
});

test.each(['too_many_codes', 'sms_paused'])('%s keeps staff sign-in on the number step', async (reason) => {
  api.mockImplementationOnce(() => reply(429, {
    error: { code: 'rate_limited', details: { retry_after_seconds: 2400, reason } },
  }));
  await act(async () => root.render(<AdminApp />));
  await act(async () => enter('tel', '0000000003'));
  await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(errorText(reason));
  expect(container.querySelector('input[type="tel"]')).toBeTruthy();
  expect(container.querySelector('[autocomplete="one-time-code"]')).toBeNull();
});

test('a locked staff PIN check shows the time and disables resend', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 27, 14, 22).getTime());
  try {
    api.mockImplementationOnce(() => reply(202)).mockImplementationOnce(() => reply(429, {
      error: { code: 'rate_limited', details: { retry_after_seconds: 480, reason: 'new_pin_required' } },
    }));
    await signIn();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Too many wrong PINs. You can ask for a new PIN from 14:30.');
    expect([...container.querySelectorAll('button')].find((button) => button.textContent === 'Send a new PIN in 8 min')?.disabled).toBe(true);
  } finally {
    now.mockRestore();
  }
});
