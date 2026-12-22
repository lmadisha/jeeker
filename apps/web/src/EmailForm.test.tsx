// @vitest-environment jsdom

import type { FetchLike } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { EmailForm } from './EmailForm';

test.each([false, true])('saves and confirms an address after loading (offline retry: %s)', async (retryOffline) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const done = vi.fn();
  const email = 'fixture@example.net';
  const keys: string[] = [];
  const fetch: FetchLike = vi.fn(async (url, init) => {
    if (init?.method === 'GET') {
      return new Response(JSON.stringify({ email: null, email_verified: false }));
    }
    if (url.endsWith('/verify')) {
      return new Response(JSON.stringify({ email, email_verified: true }));
    }
    expect(url).toBe('/v1/me/email');
    expect(JSON.parse(init?.body as string)).toEqual({ email });
    keys.push(new Headers(init?.headers).get('Idempotency-Key')!);
    if (retryOffline && keys.length === 1) throw new TypeError('connection failed');
    return new Response(JSON.stringify({ email, email_verified: false }));
  });
  const updateInput = async (value: string) => {
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const submit = () => act(async () => container.querySelector<HTMLButtonElement>('button[type=submit]')!.click());

  try {
    await act(async () => root.render(<EmailForm client={{ baseUrl: '', getToken: () => 'fixture', fetch }} onDone={done} />));
    expect(container.textContent).toContain(en.email.receipts);
    expect(container.innerHTML).toContain('light-dark(');
    await updateInput(email);
    await submit();
    if (retryOffline) {
      expect(container.textContent).toContain(en.screenState.offline);
      expect(done).not.toHaveBeenCalled();
      await submit();
      expect(keys).toEqual([keys[0], keys[0]]);
    }
    expect(container.textContent).toContain(en.email.later);
    expect(container.textContent).toContain(en.email.resendWait);
    expect(done).not.toHaveBeenCalled();

    await updateInput('654321');
    await submit();
    expect(done).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

test.each([['address', true], ['code', false]])('a refused code request stays on the %s step and says why', async (_step, verified) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const fetch: FetchLike = vi.fn(async (_url, init) => init?.method === 'GET'
    ? new Response(JSON.stringify({ email: 'fixture@example.net', email_verified: verified }))
    : new Response(JSON.stringify({
      error: { code: 'rate_limited', details: { retry_after_seconds: 2400, reason: 'too_many_codes' } },
    }), { status: 429 }));
  try {
    await act(async () => root.render(<EmailForm mode={verified ? 'change' : 'verify'} client={{ baseUrl: '', getToken: () => 'fixture', fetch }} onDone={vi.fn()} />));
    const send = () => [...container.querySelectorAll('button')].find((button) => button.textContent === en.email.send)!;
    await act(async () => send().click());
    expect(container.textContent).toContain(errorText('too_many_codes'));
    expect(container.textContent).not.toContain(en.email.resendWait);
    expect(!!container.querySelector('input[type=email]')).toBe(verified);
    expect(send().disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
