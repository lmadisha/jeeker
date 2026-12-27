// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { listNotifications } from '@jeeker/api-client';
import { type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { act, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import RootLayout from './app/_layout';
import Notifications from './src/Notifications';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({
  fonts: [false, null] as [boolean, Error | null],
  map: {} as Record<string, unknown>,
  styles: new Map<string, object>(),
}));

vi.mock('expo-font', () => ({ useFonts: (map: Record<string, unknown>) => { mocks.map = map; return mocks.fonts; } }));
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: async () => {}, hide: () => {} }));
vi.mock('expo-router', () => ({ Stack: () => <main />, Link: () => null, useRouter: () => ({}) }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: () => null }));
vi.mock('react-native', () => ({
  FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (row: { item: unknown }) => ReactNode }) =>
    <>{data.map((item, index) => <div key={index}>{renderItem({ item })}</div>)}</>,
  Pressable: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StatusBar: () => null,
  Text: ({ children, style }: { children: ReactNode; style: object }) => {
    mocks.styles.set(String(children), style);
    return <span>{children}</span>;
  },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), listNotifications: vi.fn(), watchChat: (run: (active: () => boolean) => void) => { run(() => true); return () => {}; },
}));
vi.mock('./src/AccountDeletionGate', () => ({ default: () => null }));
vi.mock('./src/components/ScreenState', () => ({ OfflineState: () => null, LoadingState: () => null, EmptyState: () => null, RequestState: () => null }));
vi.mock('./src/components/Back', () => ({ Back: () => null }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/connectivity', () => ({ useOffline: () => false }));
vi.mock('./src/Icon', () => ({ default: () => null }));
vi.mock('./src/MainTitle', () => ({ iconLinkStyle: {} }));
vi.mock('./src/me', () => ({
  MeProvider: ({ children }: { children: ReactNode }) => children, PageGuard: () => null,
  useMe: () => ({ unread: 0, refreshUnread: () => {} }),
}));
vi.mock('./src/offline-writes', () => ({ OfflineWriteNotice: () => null }));
vi.mock('./src/session', () => ({ SessionProvider: ({ children }: { children: ReactNode }) => children, useSession: () => ({ token: 'session' }) }));
vi.mock('./src/usePushNavigation', () => ({ usePushNavigation: () => {} }));
vi.mock('./src/StartupScreen', () => ({ default: () => null }));
vi.mock('./src/useChatVisible', () => ({ useChatVisible: () => true }));
vi.mock('./src/signin/ui', () => ({
  Body: () => null, Button: () => null, Screen: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: () => null, useTheme: () => ({ colours: {}, scheme: 'light' }),
}));

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

async function mount(node: ReactNode) {
  const view = document.createElement('div');
  const root = createRoot(view);
  await act(async () => root.render(node));
  const html = view.innerHTML;
  await act(async () => root.unmount());
  return html;
}

test.each([
  ['still loading', [false, null], false],
  ['loaded', [true, null], true],
  ['failed', [false, new Error('no font')], true],
] as const)('the app with its fonts %s', async (_, fonts, drawn) => {
  mocks.fonts = [...fonts];
  expect((await mount(<RootLayout />)).includes('<main>')).toBe(drawn);
  expect(mocks.map).toEqual({
    [type.title3.fontFamily]: expect.stringContaining('BricolageGrotesque-600.ttf'),
    [type.title1.fontFamily]: expect.stringContaining('BricolageGrotesque-700.ttf'),
  });
});

test('notification titles are in the text face: label when unread, body when read', async () => {
  const row = { created_at: '2026-12-11T11:00:00Z', params: {}, path: '/bookings/b' };
  vi.mocked(listNotifications).mockResolvedValue({ unread: 1, next_cursor: null, notifications: [
    { ...row, id: '1', kind: 'hire', read_at: null },
    { ...row, id: '2', kind: 'payment', read_at: row.created_at },
  ] });
  await mount(<Notifications />);
  expect(mocks.styles.get(en.notifications.hire.title)).toEqual({ ...type.label, color: undefined });
  expect(mocks.styles.get(en.notifications.payment.title)).toEqual({ ...type.body, color: undefined });
});
