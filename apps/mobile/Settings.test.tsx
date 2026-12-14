// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import type { FetchLike } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { act, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import Settings from './app/settings';
import AccountDeletionGate from './src/AccountDeletionGate';
import { SessionProvider } from './src/session';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');
const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  removePushDevices: vi.fn(),
  storage: new Map<string, string>(),
  files: new Map<string, string>(),
}));

vi.mock('expo-router', () => ({ useRouter: () => ({ replace: mocks.replace }) }));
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
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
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
    expect(mocks.replace).toHaveBeenLastCalledWith('/bookings');
    expect(mocks.storage.get('session_token')).toBe(session);
    expect(mocks.files.has(cache)).toBe(true);
    expect(mocks.files.has(queued)).toBe(true);

    await act(() => button(t.title).click());
    await act(() => button(t.confirm).click());
    expect(container.textContent).toContain(t.states.pending);

    await act(() => root.unmount());
    root = createRoot(container);
    await act(() => root.render(screen()));
    expect(container.textContent).toContain(t.states.pending);
    expect(send).toHaveBeenCalledTimes(4);
    await act(() => button(t.retry).click());
    expect(send.mock.calls[3]).toEqual(send.mock.calls[4]);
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
