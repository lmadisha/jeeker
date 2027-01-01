// @vitest-environment jsdom

import { socialProviders, type FetchLike } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { NOTIFICATION_KINDS } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, test, vi } from 'vitest';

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

const noGoogle = () => Promise.resolve(new Response(JSON.stringify({ providers: [] })));
// Settings asks whether Google is offered. Without this the question would go to the network.
beforeEach(() => { vi.stubGlobal('fetch', noGoogle); });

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
  // `send` answers and counts only the requests about the account.
  vi.stubGlobal('fetch', (url: string, init: Parameters<FetchLike>[1]) =>
    url.endsWith('/v1/auth/social') ? noGoogle() : send(url, init));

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

const t = en.settings.google;
const full = { ...account, phone: '+27820000000', email: 'me@example.net', email_verified: true };

async function open(me: object, offered = false) {
  const requests: { path: string; method: string; key?: string }[] = [];
  const answers: Record<string, string[]> = {};
  /** Without an account the next read of it gets no answer. */
  const state: { me?: object } = { me };
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string, init: { method: string; headers: Record<string, string> }) => {
    const path = url.slice(url.indexOf('/v1/'));
    requests.push({ path, method: init.method, key: init.headers['Idempotency-Key'] });
    if (path === '/v1/auth/social') return new Response(JSON.stringify({ providers: offered ? ['google'] : [] }));
    if (path === '/v1/me' && state.me) return new Response(JSON.stringify(state.me));
    if (path === '/v1/me') throw new TypeError('lost');
    if (path === '/v1/auth/social/google/start') return new Response(JSON.stringify({ url: '#google' }));
    if (answers[path]?.shift() === 'lost') throw new TypeError('lost');
    return new Response(null, { status: 204 });
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  await act(async () => root.render(<SessionProvider><SettingsForm confirmDeletion={() => {}}
    client={{ baseUrl: 'http://api', getToken: () => 'token' }} /></SessionProvider>));
  await settle();
  const button = (label: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  return {
    container, requests, answers, state, button,
    click: async (label: string) => { await act(async () => button(label)!.click()); await settle(); },
    deletes: () => requests.filter(({ method }) => method === 'DELETE'),
    close: async () => { await act(async () => root.unmount()); container.remove(); },
  };
}

test('Google: removed after a question, with the same key after a lost answer, and the focus follows', async () => {
  const page = await open({ ...full, social_providers: ['google'] });
  expect(page.container.textContent).toContain(t.on);
  await page.click(t.remove);
  expect(document.activeElement!.textContent).toBe(t.confirmTitle);
  expect(page.container.textContent).toContain(t.devices);
  await page.click(t.keep);
  expect(document.activeElement).toBe(page.button(t.remove));
  await page.click(t.remove);
  // The API removes Google, only its answer gets lost.
  page.answers['/v1/me/social/google'] = ['lost'];
  page.state.me = { ...full, social_providers: [] };
  await page.click(t.remove);
  expect(page.container.textContent).toContain(en.errors.network_error);
  expect(page.button(t.keep)).toBeDefined();
  // The button waits until the API answers again, like every write.
  expect(page.button(t.remove)!.disabled).toBe(true);
  await act(async () => { await socialProviders({ baseUrl: 'http://api' }); });
  await page.click(t.remove);
  expect(page.deletes()).toHaveLength(2);
  expect(page.deletes()[0]!.key).toBe(page.deletes()[1]!.key);
  expect(document.activeElement!.textContent).toBe(t.removed);
  expect(document.activeElement!.getAttribute('role')).toBe('status');
  expect(page.container.textContent).not.toContain(t.on);
  await page.close();
});

test.each<[string, string[] | undefined, string | undefined, string | undefined]>([
  ['gone all the same', [], t.removed, t.removed],
  ['still there', ['google'], t.on, t.remove],
  ['no answer again, so the saved copy says nothing about Google', undefined, undefined, undefined],
])('Keep Google after a lost answer reads the account again: %s', async (_case, social_providers, shown, focused) => {
  writeToken('token');
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  page.answers['/v1/me/social/google'] = ['lost'];
  page.state.me = social_providers && { ...full, social_providers };
  await page.click(t.remove);
  await page.click(t.keep);
  expect(page.container.textContent).toContain(full.email);
  expect([t.on, t.removed].filter((line) => page.container.textContent!.includes(line))).toEqual(shown ? [shown] : []);
  if (focused) expect(document.activeElement!.textContent).toBe(focused);
  await page.close();
  localStorage.clear();
  offlineStorage.clear();
});

test('after Keep Google with nothing to focus, the focus does not jump to Google later', async () => {
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  page.answers['/v1/me/social/google'] = ['lost'];
  page.state.me = full;
  await page.click(t.remove);
  await page.click(t.keep);
  page.state.me = { ...full, social_providers: ['google'] };
  await page.click(en.email.change);
  await page.click(en.settings.back);
  expect(page.button(t.remove)).toBeDefined();
  expect(document.activeElement).not.toBe(page.button(t.remove));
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
  // And it stays away when the account cannot be read the next time.
  await page.click(en.email.change);
  page.state.me = undefined;
  await page.click(en.settings.back);
  expect(page.button(en.screenState.retry)).toBeDefined();
  expect(page.container.textContent).not.toContain(t.removed);
  await page.close();
});

test.each([
  ['the phone number alone', { email: null, email_verified: false }, t.codeTo.replace('{target}', '+27820000000')],
  ['the address alone', { phone: null }, t.codeTo.replace('{target}', 'me@example.net')],
  ['no address that is not confirmed', { email_verified: false }, t.codeTo.replace('{target}', '+27820000000')],
  ['both', {}, t.codeToBoth.replace('{phone}', '+27820000000').replace('{email}', 'me@example.net')],
])('the question about Google names %s', async (_case, change, sentence) => {
  const page = await open({ ...full, ...change, social_providers: ['google'] });
  await page.click(t.remove);
  expect(page.container.textContent).toContain(sentence);
  await page.close();
});

test('Keep Google sends nothing, and without a connection Remove Google is disabled', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const page = await open({ ...full, social_providers: ['google'] });
  await page.click(t.remove);
  online.mockReturnValue(false);
  await act(async () => { window.dispatchEvent(new Event('offline')); });
  expect(page.button(t.remove)!.disabled).toBe(true);
  await page.click(t.remove);
  online.mockReturnValue(true);
  await act(async () => { window.dispatchEvent(new Event('online')); });
  await page.click(t.keep);
  expect(page.deletes()).toEqual([]);
  expect(page.container.textContent).toContain(t.on);
  await page.close();
  online.mockRestore();
});

test.each<[string, string[] | undefined, boolean, string | undefined]>([
  ['no list of providers, offered', undefined, true, undefined],
  ['not on the account, not offered', [], false, undefined],
  ['not on the account, offered', [], true, t.off],
  ['on the account, not offered', ['google'], false, t.on],
])('the Google section with %s', async (_case, social_providers, offered, shown) => {
  const page = await open({ ...full, social_providers }, offered);
  const section = page.container.querySelector(`section[aria-label=${t.title}]`);
  expect(section?.querySelector('p')?.textContent ?? section?.textContent).toBe(shown);
  expect(!!page.button(en.signIn.continueGoogle)).toBe(shown === t.off);
  await page.close();
});

test('Continue with Google in Settings waits for a connection and remembers which account asked', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const page = await open({ ...full, social_providers: [] }, true);
  online.mockReturnValue(false);
  await act(async () => { window.dispatchEvent(new Event('offline')); });
  expect(page.button(en.signIn.continueGoogle)!.disabled).toBe(true);
  online.mockReturnValue(true);
  await act(async () => { window.dispatchEvent(new Event('online')); });
  await page.click(en.signIn.continueGoogle);
  expect(window.location.hash).toBe('#google');
  expect(sessionStorage.getItem('jeeker:oauth-account')).toBe(full.id);
  await page.close();
  sessionStorage.clear();
  online.mockRestore();
});
