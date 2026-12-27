// @vitest-environment jsdom

import type { FetchLike } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { NOTIFICATION_KINDS } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import AccountDeletionGate from './AccountDeletionGate';
import { SessionProvider } from './session';
import Settings, { SettingsForm } from './Settings';
import { offlineQueueStorage, offlineStorage, readToken, writeToken } from './token-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const defaults = Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, true]));
const account = {
  id: 'client', first_name: 'Demo', photo_url: null, types: ['client'], suspended: false,
  permissions: { 'account.manage': 'own', 'roles.switch': 'own' },
  settings: { language: 'en', notifications: defaults },
};

test('switches the notification only after saving and retries the same change when offline', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const result = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

  const send = vi.fn<FetchLike>()
    .mockResolvedValueOnce(result(account))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(result({ settings: { language: 'en', notifications: { ...defaults, message: false } } }));

  try {
    await act(() => root.render(<SessionProvider><SettingsForm confirmDeletion={() => {}} client={{ baseUrl: 'http://api', getToken: () => 'token', fetch: send }} /></SessionProvider>));
    const switches = container.querySelectorAll<HTMLInputElement>('input[role="switch"]');
    expect(switches).toHaveLength(NOTIFICATION_KINDS.length);
    const message = [...switches].find((input) => input.labels?.[0]?.textContent === en.notifications.message.title)!;
    expect(message.checked).toBe(true);
    const language = container.querySelector<HTMLButtonElement>('button[aria-haspopup=listbox]')!;
    expect(language.getAttribute('aria-label')).toBe(`${en.settings.language}, ${en.settings.languages.en}`);
    expect(container.querySelector('details summary')?.textContent).toBe(en.settings.cancellation);
    expect(container.querySelector('section a')).toBeNull();

    await act(() => message.click());
    expect(message.checked).toBe(true);
    expect(container.textContent).toContain(en.screenState.offline);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === en.screenState.retry)!;
    await act(() => retry.click());

    expect(message.checked).toBe(false);
    expect([...switches].filter((input) => input.checked)).toHaveLength(NOTIFICATION_KINDS.length - 1);
    expect(container.textContent).toContain(en.settings.saved);
    const [first, second] = [send.mock.calls[1]!, send.mock.calls[2]!];
    expect(first).toEqual(second);
    expect(second[1]).toMatchObject({
      method: 'PATCH',
      headers: { 'Idempotency-Key': expect.any(String) },
      body: JSON.stringify({ settings: { notifications: { message: false } } }),
    });
  } finally {
    await act(() => root.unmount());
  }
});

test('shows payment and cancellation switches as on and locked with an explanation', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const send = vi.fn<FetchLike>().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({
      ...account,
      settings: { ...account.settings, notifications: { ...defaults, payment: false, cancellation: false } },
    }),
  });

  try {
    await act(() => root.render(<SessionProvider><SettingsForm confirmDeletion={() => {}} client={{ baseUrl: 'http://api', getToken: () => 'token', fetch: send }} /></SessionProvider>));
    const switches = [...container.querySelectorAll<HTMLInputElement>('input[role="switch"]')];
    for (const kind of ['payment', 'cancellation'] as const) {
      const input = switches.find((control) => control.labels?.[0]?.textContent === en.notifications[kind].title)!;
      expect(input.checked).toBe(true);
      expect(input.disabled).toBe(true);
      const reason = container.querySelector(`[id="${input.getAttribute('aria-describedby')}"]`);
      expect(reason?.textContent).toBe('Payment and cancellation notices are always sent');
      await act(() => input.click());
    }
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    await act(() => root.unmount());
  }
});

test('shows the configured policy links and replaces the cancellation summary with its link', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const policy_urls = {
    terms: 'https://policies.example.test/terms',
    privacy: 'https://policies.example.test/privacy',
    cancellation: 'https://policies.example.test/cancellations',
  };
  const send = vi.fn<FetchLike>().mockResolvedValue({
    ok: true, status: 200, json: async () => ({ ...account, policy_urls }),
  });

  try {
    await act(() => root.render(<SessionProvider><SettingsForm confirmDeletion={() => {}} client={{ baseUrl: 'http://api', getToken: () => 'token', fetch: send }} /></SessionProvider>));
    expect([...container.querySelectorAll('section a')].map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [en.settings.terms, policy_urls.terms],
      [en.settings.privacy, policy_urls.privacy],
      [en.settings.cancellation, policy_urls.cancellation],
    ]);
    expect(container.querySelector('details')).toBeNull();
  } finally {
    await act(() => root.unmount());
  }
});

test('asks for explicit confirmation and restores a pending erasure on reload without reopening the account', async () => {
  localStorage.clear();
  const { scope } = writeToken('erasure-session');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  offlineQueueStorage.write(scope, 'queued-key', JSON.stringify({
    key: 'queued-key', target: 'application', kind: 'sendMessage', body: 'Queued message',
    state: 'waiting', addedAt: Date.now(),
  }));
  const confirm = en.settings.deletion;
  const result = (status: number, value: unknown) => ({ ok: status === 200, status, json: async () => value });
  const send = vi.fn<FetchLike>()
    .mockResolvedValueOnce(result(200, account))
    .mockResolvedValueOnce(result(503, { error: { code: 'account_deletion_cleanup_pending' } }))
    .mockResolvedValueOnce(result(200, { deleted: true }));
  vi.stubGlobal('fetch', send);

  const container = document.createElement('div');
  let root = createRoot(container);
  const screen = () => <SessionProvider><AccountDeletionGate><Settings /></AccountDeletionGate></SessionProvider>;
  const button = (label: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === label)!;

  try {
    await act(() => root.render(screen()));
    await act(() => button(confirm.title).click());
    expect(container.textContent).toContain(confirm.irreversible);
    expect(send).toHaveBeenCalledOnce();
    online.mockReturnValue(false);
    await act(() => window.dispatchEvent(new Event('offline')));
    expect(button(confirm.confirm).disabled).toBe(true);
    expect(container.textContent).toContain(en.screenState.offlineWrite);
    await act(() => button(confirm.confirm).click());
    expect(send).toHaveBeenCalledOnce();
    await act(() => button(confirm.cancel).click());
    expect(send).toHaveBeenCalledOnce();

    online.mockReturnValue(true);
    await act(() => window.dispatchEvent(new Event('online')));
    await act(() => button(confirm.title).click());
    await act(() => button(confirm.confirm).click());
    expect(container.textContent).toContain(confirm.states.pending);
    expect(container.textContent).not.toContain(account.first_name);
    expect(offlineStorage.read()).not.toBeNull();
    expect(offlineQueueStorage.list(scope)).toHaveLength(1);

    await act(() => root.unmount());
    root = createRoot(container);
    await act(() => root.render(screen()));
    expect(container.textContent).toContain(confirm.states.pending);
    expect(send).toHaveBeenCalledTimes(2);
    await act(() => button(confirm.retry).click());
    expect(send.mock.calls[1]).toEqual(send.mock.calls[2]);
    expect(container.textContent).toContain(confirm.states.complete);
    expect(readToken()).toBeNull();
    expect(offlineStorage.read()).toBeNull();
    expect(offlineQueueStorage.list(scope)).toEqual([]);
  } finally {
    await act(() => root.unmount());
    localStorage.clear();
    offlineStorage.clear();
    online.mockRestore();
    hidden.mockRestore();
    vi.unstubAllGlobals();
  }
});
