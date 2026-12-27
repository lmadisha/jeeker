// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { applyToJob, getMe, getOpenJob } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { hasTabs, type MeResponse, type OpenJobDetail, type UserType } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';

import TabsLayout from './app/(tabs)/_layout';
import ApplyToJob from './src/ApplyToJob';
import { NotAllowedState } from './src/components/ScreenState';
import TabBar from './src/TabBar';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({
  path: '/for-you',
  side: 'worker' as string | undefined,
  router: { push: vi.fn(), navigate: vi.fn(), dismissTo: vi.fn() },
  os: 'android',
  keyboard: new Map<string, () => void>(),
}));

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), getMe: vi.fn(), getOpenJob: vi.fn(), applyToJob: vi.fn(),
}));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    Link: ({ children, href, dismissTo }: { children: ReactNode; href: unknown; dismissTo?: boolean }) =>
      <a data-href={String(href)} data-dismiss={String(!!dismissTo)}>{children}</a>,
    useRouter: () => mocks.router,
    usePathname: () => mocks.path,
    useLocalSearchParams: () => ({ id: 'job' }),
    useFocusEffect: (callback: () => void | (() => void)) => { useEffect(() => callback(), [callback]); },
  };
});
vi.mock('expo-router/js-tabs', () => ({
  Tabs: Object.assign(({ children }: { children?: ReactNode }) => <nav>{children}</nav>, {
    Screen: ({ name }: { name: string }) => <i data-screen={name} />,
  }),
}));
vi.mock('react-native', () => ({
  Keyboard: {
    addListener: (event: string, listener: () => void) => {
      mocks.keyboard.set(event, listener);
      return { remove: () => { mocks.keyboard.delete(event); } };
    },
  },
  Platform: { get OS() { return mocks.os; } },
  Pressable: ({ children, onPress, accessibilityRole, accessibilityLabel, accessibilityState }: {
    children: ReactNode; onPress?: () => void; accessibilityRole?: string; accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean };
  }) => <button role={accessibilityRole} aria-label={accessibilityLabel} aria-selected={accessibilityState?.selected} onClick={onPress}>{children}</button>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StyleSheet: { hairlineWidth: 1 },
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  View: ({ children, accessibilityRole, collapsable }: { children?: ReactNode; accessibilityRole?: string; collapsable?: boolean }) =>
    <div role={accessibilityRole} data-collapsable={String(collapsable !== false)}>{children}</div>,
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('./src/me', () => ({ useMe: () => ({ side: mocks.side }) }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/location', () => ({ getDeviceLocation: async () => ({ lat: -26, lng: 28 }) }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Field: () => null,
  Screen: ({ children, action }: { children: ReactNode; action?: ReactNode }) => <main>{children}{action}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

async function mount(node: ReactNode) {
  const view = document.createElement('div');
  await act(async () => createRoot(view).render(node));
  return view;
}
const tabs = (view: HTMLElement) => [...view.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const names = (view: HTMLElement) => tabs(view).map((tab) => tab.getAttribute('aria-label'));
const selected = (view: HTMLElement) => names(view).filter((_, i) => tabs(view)[i]!.getAttribute('aria-selected') === 'true');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  mocks.path = '/for-you';
  mocks.side = 'worker' satisfies UserType;
  mocks.os = 'android';
  mocks.keyboard.clear();
});

test('each side has its five tabs', async () => {
  const { forYou, browse, bookings, chats, profile, myJobs, payments } = en.nav;
  const worker = await mount(<TabBar />);
  expect(worker.querySelector('[role="tablist"]')).not.toBeNull();
  expect(names(worker)).toEqual([forYou, browse, bookings, chats, profile]);
  mocks.side = 'client';
  mocks.path = '/jobs';
  const client = await mount(<TabBar />);
  expect(names(client)).toEqual([myJobs, bookings, chats, payments, profile]);
  expect(selected(client)).toEqual([myJobs]);
});

test('on iOS the bar and its tabs use the roles that VoiceOver knows', async () => {
  mocks.os = 'ios';
  const { forYou, browse, bookings, chats, profile } = en.nav;
  const items = [...(await mount(<TabBar />)).querySelectorAll('[role="tabbar"][data-collapsable="false"] > [role="button"]')];
  expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([forYou, browse, bookings, chats, profile]);
  expect(items.map((item) => item.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false', 'false']);
});

test('the tab group holds and declares the eight main screens of both sides', async () => {
  const files = (readdirSync(resolve('apps/mobile/app/(tabs)'), { recursive: true }) as string[])
    .filter((file) => file.endsWith('.tsx') && file !== '_layout.tsx')
    .map((file) => file.replace(/\.tsx$/, ''));
  const routes = files.map((file) => `/${file.replace(/\/index$/, '')}`);
  expect(routes.sort()).toEqual(['/bookings', '/browse', '/chats', '/earnings', '/for-you', '/jobs', '/payments', '/profile']);
  expect(routes.every(hasTabs)).toBe(true);
  // The router leaves out every page that the layout does not name, and shows an empty screen without any.
  const layout = await mount(<TabsLayout />);
  expect([...layout.querySelectorAll('[data-screen]')].map((screen) => screen.getAttribute('data-screen')).sort()).toEqual(files.sort());
});

test('the open tab is selected, and pressing another one opens it', async () => {
  const view = await mount(<TabBar />);
  expect(selected(view)).toEqual([en.nav.forYou]);
  await act(async () => tabs(view)[1]!.click());
  expect(mocks.router.navigate).toHaveBeenCalledExactlyOnceWith('/browse');
});

test('Earnings keeps the bar with Profile marked, and Profile opens from it', async () => {
  mocks.path = '/earnings';
  const view = await mount(<TabBar />);
  expect(selected(view)).toEqual([en.nav.profile]);
  await act(async () => tabs(view)[4]!.click());
  expect(mocks.router.navigate).toHaveBeenCalledExactlyOnceWith('/profile');
});

test('no bar while the side is unknown', async () => {
  mocks.side = undefined;
  expect((await mount(<TabBar />)).innerHTML).toBe('');
});

test('on Android the bar gives way to the keyboard, on iOS the keyboard covers it', async () => {
  const view = await mount(<TabBar />);
  await act(async () => mocks.keyboard.get('keyboardDidShow')!());
  expect(tabs(view)).toEqual([]);
  await act(async () => mocks.keyboard.get('keyboardDidHide')!());
  expect(tabs(view)).toHaveLength(5);
  mocks.os = 'ios';
  mocks.keyboard.clear();
  await mount(<TabBar />);
  expect(mocks.keyboard.size).toBe(0);
});

test('View bookings returns to the tabs, and other pages still open on top', async () => {
  const view = await mount(<>
    <NotAllowedState message="Closed" href="/bookings" label={en.screenState.viewBookings} />
    <NotAllowedState message="Unverified" href="/verify-id" label={en.notVerified.action} />
  </>);
  const [bookings, verify] = [...view.querySelectorAll('button')];
  await act(async () => bookings!.click());
  expect(mocks.router.dismissTo).toHaveBeenCalledExactlyOnceWith('/bookings');
  expect(mocks.router.push).not.toHaveBeenCalled();
  await act(async () => verify!.click());
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith('/verify-id');
});

test('after an application was sent, Back to Browse returns to the tabs', async () => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue({
    id: 'job', title: 'Set up chairs', starts_at: '2026-12-20T12:00:00Z', price_cents: 10000, currency: 'ZAR', applied: false, requirements: [],
    my_offering: { rate_cents: null, currency: 'ZAR', jobs_completed: 0, rating_avg: null },
  } as unknown as OpenJobDetail);
  vi.mocked(applyToJob).mockResolvedValue({ id: 'application' } as never);
  const view = await mount(<ApplyToJob />);
  await act(async () => [...view.querySelectorAll('button')].find((b) => b.textContent === en.browseJobs.sendApplication)!.click());
  expect(view.textContent).toContain(en.browseJobs.applicationSent);
  expect(view.querySelector('[data-href="/browse"]')!.getAttribute('data-dismiss')).toBe('true');
});
