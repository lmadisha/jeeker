// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import Phone from './Phone';

const { session } = vi.hoisted(() => ({
  session: { token: 'fixture', phone: undefined as string | undefined, startPin: vi.fn() },
}));
vi.mock('../session', () => ({ useSession: () => session }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, back() {} }) }));

test.each([
  [undefined, false],
  ['+27821234567', true],
])('a rate-limited linking send opens the code step only for a number just sent to (last sent: %s)', async (sentTo, opens) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    error: { code: 'rate_limited', message: 'Wait.', details: { retry_after_seconds: 20 } },
  }), { status: 429, headers: { 'Retry-After': '20' } })));
  session.phone = sentTo;
  session.startPin.mockClear();
  const onPhoneCode = vi.fn();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Phone onPhoneCode={onPhoneCode} />));
    const input = container.querySelector<HTMLInputElement>('input:not([role=combobox])')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, '082 123 4567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
    expect(onPhoneCode).toHaveBeenCalledTimes(opens ? 1 : 0);
    expect(session.startPin).toHaveBeenCalledTimes(opens ? 1 : 0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

test('a send refused for too many changes stays on the page, also for a number just sent to', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    error: { code: 'rate_limited', message: 'x', details: { reason: 'too_many_requests', retry_after_seconds: 20 } },
  }), { status: 429 })));
  session.phone = '+27821234567';
  session.startPin.mockClear();
  const onPhoneCode = vi.fn();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Phone onPhoneCode={onPhoneCode} />));
    const input = container.querySelector<HTMLInputElement>('input:not([role=combobox])')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, '082 123 4567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
    expect(onPhoneCode).not.toHaveBeenCalled();
    expect(session.startPin).not.toHaveBeenCalled();
    expect(container.textContent).toContain(en.errors.rate_limited);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
