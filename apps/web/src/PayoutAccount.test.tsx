// @vitest-environment jsdom

import type { FetchLike } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { PayoutAccountView } from './PayoutAccount';

vi.mock('next/link', () => ({ default: ({ children }: { children: unknown }) => children }));

const t = en.payoutAccount;
// A test value for this file only. It must leave the screen once saved.
const NUMBER = '62012345678';
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number, code: string, details?: unknown) => ({
  ok: false,
  status,
  json: async () => ({ error: { code, message: 'x', details } }),
});

async function render(
  run: (container: HTMLDivElement, show: (fetch: FetchLike) => Promise<void>) => Promise<void>,
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = () => {}; // jsdom has none
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await run(container, (fetch) =>
      act(async () =>
        root.render(<PayoutAccountView client={{ baseUrl: '', getToken: () => 'test', fetch }} />),
      ),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
}

const button = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === label)!;
async function type(container: HTMLElement, label: string, value: string) {
  const input = [...container.querySelectorAll('input')].find((item) =>
    item.getAttribute('aria-describedby') !== null || item.id
      ? container.querySelector(`label[for="${item.id}"]`)?.textContent === label
      : false,
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function pickType(container: HTMLElement, label: string) {
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-haspopup=listbox]')!.click(),
  );
  await act(async () =>
    [...container.querySelectorAll<HTMLElement>('[role=option]')]
      .find((o) => o.textContent === label)!
      .click(),
  );
}
async function fill(container: HTMLElement, number = NUMBER) {
  await type(container, t.accountHolder, 'Thandi Test');
  await type(container, t.bankCode, '250655');
  await type(container, t.accountNumber, number);
  await pickType(container, t.savings);
}

test('shows loading, then the empty state with a form that asks for numbers on a numeric keyboard', async () => {
  await render(async (container, show) => {
    let resolve!: (value: ReturnType<typeof ok>) => void;
    await show(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    expect(container.textContent).toContain(t.loading);
    await act(async () => resolve(ok({ exists: false, updatedAt: null })));
    expect(container.textContent).toContain(t.empty);
    const numeric = [...container.querySelectorAll('input')].filter(
      (input) => input.inputMode === 'numeric',
    );
    expect(numeric).toHaveLength(2);
  });
});

test('handles offline and retries to the saved state, offering Replace', async () => {
  await render(async (container, show) => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(ok({ exists: true, updatedAt: '2026-12-12T10:00:00.000Z' }));
    await show(fetch);
    expect(container.querySelector('[role=alert]')?.textContent).toContain(
      errorText('network_error'),
    );
    await act(async () => button(container, t.retry).click());
    expect(container.textContent).toContain(t.saved);
    expect(container.querySelector('form')).toBeNull();
    await act(async () => button(container, t.replace).click());
    expect(container.querySelector('form')).not.toBeNull();
    await act(async () => button(container, t.cancel).click());
    expect(container.querySelector('form')).toBeNull();
  });
});

test('sends the details once, then clears every field and shows the saved state', async () => {
  await render(async (container, show) => {
    const calls: { method: string; body?: string; key?: string }[] = [];
    const fetch: FetchLike = async (_url, init) => {
      calls.push({
        method: init.method,
        body: init.body as string,
        key: init.headers['Idempotency-Key'],
      });
      if (init.method === 'POST') return ok({ saved: true, updatedAt: '2026-12-12T10:00:00.000Z' });
      return ok(
        calls.some((call) => call.method === 'POST')
          ? { exists: true, updatedAt: '2026-12-12T10:00:00.000Z' }
          : { exists: false, updatedAt: null },
      );
    };
    await show(fetch);
    await fill(container, '6201 2345 678');
    await act(async () => button(container, t.save).click());
    const post = calls.find((call) => call.method === 'POST')!;
    expect(JSON.parse(post.body!)).toEqual({
      accountHolder: 'Thandi Test',
      bankCode: '250655',
      accountNumber: NUMBER,
      accountType: 'savings',
    });
    expect(post.key).toBeTruthy();
    expect(container.textContent).toContain(t.saved);
    expect(container.querySelector('form')).toBeNull();
    expect(container.innerHTML).not.toContain(NUMBER);
    // Replacing starts from empty fields.
    await act(async () => button(container, t.replace).click());
    expect([...container.querySelectorAll('input')].every((input) => input.value === '')).toBe(
      true,
    );
  });
});

test('names an invalid field without sending, and keeps the same key when a failed save is retried', async () => {
  await render(async (container, show) => {
    const keys: (string | undefined)[] = [];
    const fetch: FetchLike = async (_url, init) => {
      if (init.method === 'GET')
        return ok(
          keys.length > 1
            ? { exists: true, updatedAt: '2026-12-12T10:00:00.000Z' }
            : { exists: false, updatedAt: null },
        );
      keys.push(init.headers['Idempotency-Key']);
      return keys.length === 1
        ? fail(502, 'provider_unavailable')
        : ok({ saved: true, updatedAt: '2026-12-12T10:00:00.000Z' });
    };
    await show(fetch);
    await fill(container, '123');
    await act(async () => button(container, t.save).click());
    expect(keys).toHaveLength(0);
    expect(container.textContent).toContain(t.fieldInvalid);

    await type(container, t.accountNumber, NUMBER);
    await act(async () => button(container, t.save).click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain(
      errorText('provider_unavailable'),
    );
    // The fields stay so that a retry is possible.
    expect([...container.querySelectorAll('input')].some((input) => input.value === NUMBER)).toBe(
      true,
    );
    await act(async () => button(container, t.save).click());
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(container.textContent).toContain(t.saved);
  });
});
