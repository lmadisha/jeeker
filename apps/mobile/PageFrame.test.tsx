// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { act, useEffect, type ReactNode } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';

import RootLayout from './app/_layout';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({ os: 'ios', route: 'post-job', offline: false, refused: [] as object[] }));

vi.mock('expo-font', () => ({ useFonts: () => [true, null] }));
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: async () => {}, hide: () => {} }));
vi.mock('expo-router', () => ({
  Stack: ({ screenLayout }: { screenLayout: (screen: { route: { name: string }; children: ReactNode }) => ReactNode }) =>
    screenLayout({ route: { name: mocks.route }, children: <p>Page</p> }),
}));
vi.mock('react-native', () => ({
  KeyboardAvoidingView: ({ children, behavior, enabled, onLayout }: {
    children: ReactNode; behavior?: string; enabled?: boolean; onLayout?: () => void;
  }) => {
    useEffect(() => onLayout?.(), [onLayout]);
    return <main data-behavior={behavior} data-enabled={String(enabled)}>{children}</main>;
  },
  Platform: { get OS() { return mocks.os; } },
  StatusBar: () => null,
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  SafeAreaView: ({ children, edges }: { children: ReactNode; edges: string[] }) =>
    <header data-edges={edges.join()}>{children}</header>,
}));
vi.mock('@jeeker/api-client', () => ({ getMe: vi.fn() }));
vi.mock('./src/AccountDeletionGate', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('./src/components/ScreenState', () => ({ OfflineState: () => null }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/connectivity', () => ({ useOffline: () => mocks.offline }));
vi.mock('./src/me', () => ({ MeProvider: ({ children }: { children: ReactNode }) => children, PageGuard: () => null }));
vi.mock('./src/offline-writes', () => ({ OfflineWriteNotice: () => null, useQueueSnapshot: () => ({ refused: mocks.refused }) }));
vi.mock('./src/session', () => ({ SessionProvider: ({ children }: { children: ReactNode }) => children, useSession: () => ({ token: 'session' }) }));
vi.mock('./src/usePushNavigation', () => ({ usePushNavigation: () => {} }));
vi.mock('./src/StartupScreen', () => ({ default: () => null }));
vi.mock('./src/signin/ui', () => ({ useTheme: () => ({ colours: {}, scheme: 'light' }) }));

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
beforeEach(() => Object.assign(mocks, { os: 'ios', route: 'post-job', offline: false, refused: [] }));

async function mount() {
  const view = document.createElement('div');
  const root = createRoot(view);
  await act(async () => root.render(<RootLayout />));
  return view;
}

test('on iOS one keyboard frame holds the notice and, below it, the page in its own safe area', async () => {
  const view = await mount();
  const frames = view.querySelectorAll('main');
  expect(frames).toHaveLength(1);
  expect(frames[0]!.getAttribute('data-behavior')).toBe('padding');
  expect(frames[0]!.getAttribute('data-enabled')).toBe('true');
  expect(view.querySelector('main > header + section > p')!.textContent).toBe('Page');
  expect(view.querySelectorAll('section')).toHaveLength(1);
});

test('the frame is off for the pages with tabs', async () => {
  mocks.route = '(tabs)';
  expect((await mount()).querySelector('main')!.getAttribute('data-enabled')).toBe('false');
});

test('Android gets no keyboard behaviour', async () => {
  mocks.os = 'android';
  expect((await mount()).querySelector('main')!.hasAttribute('data-behavior')).toBe(false);
});

test.each([
  ['offline', true, [], 'top'],
  ['online with a refused action', false, [{}], 'top'],
  ['online without one', false, [], ''],
])('the top space of the notice, %s', async (_, offline, refused, edges) => {
  Object.assign(mocks, { offline, refused });
  expect((await mount()).querySelector('header')!.getAttribute('data-edges')).toBe(edges);
});

// A second frame inside a page would leave the room for the keyboard twice. The picker is a window of its own.
test('only the page frame and the picker make room for the keyboard', () => {
  const files = ['app', 'src'].flatMap((folder) =>
    (readdirSync(resolve('apps/mobile', folder), { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
      .map((file) => `${folder}/${file}`));
  expect(files.filter((file) => readFileSync(resolve('apps/mobile', file), 'utf8').includes('KeyboardAvoidingView')).sort())
    .toEqual(['app/_layout.tsx', 'src/components/Picker.tsx']);
});
