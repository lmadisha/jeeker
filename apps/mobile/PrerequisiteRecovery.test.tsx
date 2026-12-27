// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, applyToJob, getEarnings, getJobApplicants, getMe, getOpenJob, rejectApplication, setOfflineSession, setShortlisted } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { JobApplicant, MeResponse, OpenJobDetail } from '@jeeker/shared';
import { act, useEffect, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import Applicants from './src/Applicants';
import ApplyToJob from './src/ApplyToJob';
import BrowseJobs from './src/BrowseJobs';
import Earnings from './src/Earnings';
import { getDeviceLocation } from './src/location';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');
const navigation = vi.hoisted(() => ({ focused: true, push: vi.fn() }));

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  applyToJob: vi.fn(),
  getEarnings: vi.fn(),
  getJobApplicants: vi.fn(),
  rejectApplication: vi.fn(),
  setShortlisted: vi.fn(),
  getMe: vi.fn(),
  getOpenJob: vi.fn(),
}));
vi.mock('expo-router', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href} onClick={(event) => { event.preventDefault(); navigation.push(href); }}>{children}</a>
  ),
  useFocusEffect: (callback: () => void | (() => void)) => {
    useEffect(() => navigation.focused ? callback() : undefined, [callback, navigation.focused]);
  },
  useIsFocused: () => navigation.focused,
  useLocalSearchParams: () => ({ id: 'job' }),
  useRouter: () => ({ push: navigation.push }),
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => 'cards',
  setItemAsync: async () => {},
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  Animated: { Value: class {}, View: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Platform: { OS: 'ios' },
  FlatList: <Item,>({ data, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, renderItem }: {
    data?: Item[];
    keyExtractor: (item: Item) => string;
    ListHeaderComponent: ReactNode;
    ListEmptyComponent: ReactNode;
    ListFooterComponent: ReactNode;
    renderItem: (info: { item: Item }) => ReactNode;
  }) => <div>
    {ListHeaderComponent}
    {data?.length ? data.map((item) => <div key={keyExtractor(item)}>{renderItem({ item })}</div>) : ListEmptyComponent}
    {ListFooterComponent}
  </div>,
  Pressable: ({ children, accessibilityActions, onAccessibilityAction }: {
    children: ReactNode;
    accessibilityActions?: { name: string; label: string }[];
    onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
  }) => <div>
    {children}
    {accessibilityActions?.map(({ name, label }) =>
      <button key={name} data-native-action={name} onClick={() => onAccessibilityAction?.({ nativeEvent: { actionName: name } })}>{label}</button>
    )}
  </div>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StyleSheet: { hairlineWidth: 1 },
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/location', () => ({ getDeviceLocation: vi.fn<typeof getDeviceLocation>(async () => ({ lat: -26, lng: 28 })) }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Field: ({ value, onChangeText }: { value: string; onChangeText: (value: string) => void }) =>
    <textarea value={value} onChange={(event) => onChangeText(event.target.value)} />,
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

const eligibleJob = {
  id: 'job',
  title: 'Set up chairs',
  price_cents: 10000,
  currency: 'ZAR',
  applied: false,
  requirements: [],
  my_offering: { rate_cents: null, currency: 'ZAR', jobs_completed: 0, rating_avg: null },
} as OpenJobDetail;

async function withScreen(Screen: () => ReactNode, verify: (
  view: HTMLElement, setFocused: (focused: boolean) => Promise<void>,
) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const view = document.createElement('div');
  const root = createRoot(view);
  const setFocused = async (focused: boolean) => {
    navigation.focused = focused;
    await act(async () => root.render(<Screen />));
  };
  try {
    await setFocused(true);
    await verify(view, setFocused);
  } finally {
    await act(async () => root.unmount());
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  }
}

const button = (view: HTMLElement, label: string) =>
  Array.from(view.querySelectorAll('button')).find((item) => item.textContent === label)!;

test('Browse distinguishes denied and unavailable location and then loads live or saved cards', async () => {
  const locate = vi.mocked(getDeviceLocation);
  locate.mockResolvedValueOnce('denied').mockResolvedValueOnce('unavailable').mockResolvedValueOnce({ lat: -26, lng: 28 });
  const card = {
    id: 'tables', category_name: 'Events', title: 'Set out tables',
    starts_at: '2026-12-20T12:00:00Z', currency: 'ZAR', price_cents: 25000,
    urgent: false, distance_m: 1200,
  };
  let reachable = true;
  const fetch = vi.fn(async (url: string) => {
    if (!reachable) throw new TypeError('Network down');
    return new Response(JSON.stringify(url.endsWith('/v1/me') ? {} : { jobs: [card], next_cursor: 'another-page' }));
  });
  let snapshot: string | null = null;
  const storage = {
    read: () => snapshot,
    write: (value: string) => { snapshot = value; },
    clear: () => { snapshot = null; },
  };
  setOfflineSession({ token: 'session', scope: 'worker' }, storage);
  vi.stubGlobal('fetch', fetch);

  try {
    await withScreen(BrowseJobs, async (view) => {
      expect(view.textContent).toContain(en.browseJobs.locationError);
      expect(button(view, en.screenState.openSettings)).toBeDefined();
      await act(async () => button(view, en.screenState.checkAgain).click());
      expect(view.textContent).toContain(en.screenState.locationUnavailable);
      expect(view.textContent).not.toContain(en.browseJobs.locationError);
      expect(button(view, en.screenState.openSettings)).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(2);
      await act(async () => button(view, en.screenState.checkAgain).click());
      expect(view.textContent).toContain(card.title);
      expect(view.textContent).toContain(en.browseJobs.loadMore);
    });

    locate.mockResolvedValue('unavailable');
    vi.stubGlobal('fetch', fetch);
    await withScreen(BrowseJobs, async (view, setFocused) => {
      expect(view.textContent).toContain(en.screenState.locationUnavailable);
      reachable = false;
      await act(async () => button(view, en.screenState.checkAgain).click());
      expect(view.textContent).toContain(card.title);
      expect(view.textContent).not.toContain(en.browseJobs.loadMore);
      expect(locate).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenCalledTimes(2);

      reachable = true;
      await setFocused(false);
      await setFocused(true);
      expect(view.textContent).toContain(en.screenState.locationUnavailable);
    });
  } finally {
    setOfflineSession(null, storage);
  }
});

test('Apply reloads the job when returning from adding a category', async () => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob)
    .mockResolvedValueOnce({ ...eligibleJob, my_offering: null })
    .mockResolvedValueOnce(eligibleJob);

  await withScreen(ApplyToJob, async (view, setFocused) => {
    expect(getOpenJob).toHaveBeenCalledTimes(1);
    expect(button(view, en.browseJobs.sendApplication).disabled).toBe(true);
    await act(async () => button(view, en.forYou.addCategory).click());
    expect(navigation.push).toHaveBeenCalledWith('/offerings/add');
    await setFocused(false);
    expect(getOpenJob).toHaveBeenCalledTimes(1);
    await setFocused(true);
    expect(getOpenJob).toHaveBeenCalledTimes(2);
    expect(button(view, en.browseJobs.sendApplication).disabled).toBe(false);
    expect(applyToJob).toHaveBeenCalledTimes(0);
  });
});

test('Earnings reloads when returning from ID verification', async () => {
  vi.mocked(getEarnings)
    .mockRejectedValueOnce(new ApiError(403, 'id_not_verified', 'Verify your ID.'))
    .mockResolvedValueOnce({ paid_cents: 0, held_cents: 0, currency: 'ZAR', bookings: [] });

  await withScreen(Earnings, async (view, setFocused) => {
    expect(getEarnings).toHaveBeenCalledTimes(1);
    await act(async () => button(view, en.notVerified.action).click());
    expect(navigation.push).toHaveBeenCalledWith('/verify-id');
    await setFocused(false);
    expect(getEarnings).toHaveBeenCalledTimes(1);
    await setFocused(true);
    expect(getEarnings).toHaveBeenCalledTimes(2);
    expect(view.textContent).toContain(en.earnings.empty);
  });
});

test('Apply checks certificate approval again on return', async () => {
  const requirement = { id: 'certificate', name: 'First aid', status: 'needed' } as const;
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob)
    .mockResolvedValueOnce({ ...eligibleJob, requirements: [requirement] })
    .mockResolvedValueOnce({ ...eligibleJob, requirements: [{ ...requirement, status: 'approved' }] });

  await withScreen(ApplyToJob, async (view, setFocused) => {
    expect(button(view, en.browseJobs.sendApplication).disabled).toBe(true);
    await act(async () => view.querySelector<HTMLAnchorElement>('a[href="/certificates"]')!.click());
    expect(navigation.push).toHaveBeenCalledWith('/certificates');
    await setFocused(false);
    await setFocused(true);
    expect(button(view, en.browseJobs.sendApplication).disabled).toBe(false);
  });
});

test('native applicant actions share the visible card decisions and the rejection undo window', async () => {
  const candidate: JobApplicant = {
    application_id: 'first', status: 'pending', shortlisted: false, note: null,
    applied_at: '2026-12-09T09:00:00Z',
    worker: { id: 'worker', first_name: 'Lebo', id_verified: true, photo_url: null },
    offering: { rate_cents: 10000, currency: 'ZAR', jobs_completed: 0, rating_avg: null },
    reason: { source: 'rules', code: 'new_worker', params: {} },
  };
  vi.mocked(getJobApplicants).mockResolvedValue([
    candidate,
    { ...candidate, application_id: 'second', worker: { ...candidate.worker, first_name: 'Sam' } },
  ]);
  vi.mocked(setShortlisted).mockResolvedValue({ id: 'first', shortlisted: true });
  vi.mocked(rejectApplication).mockResolvedValue({ id: 'second', status: 'rejected' });
  vi.useFakeTimers();
  try {
    await withScreen(Applicants, async (view) => {
      const nativeAction = (name: string) => view.querySelector<HTMLButtonElement>(`[data-native-action="${name}"]`)!;
      expect(nativeAction('shortlist').textContent).toBe(en.shortlist.add);
      expect(nativeAction('reject').textContent).toBe(en.applicants.reject);
      await act(async () => nativeAction('shortlist').click());
      expect(setShortlisted).toHaveBeenCalledWith(expect.anything(), 'first', true);
      await act(async () => nativeAction('reject').click());
      expect(rejectApplication).not.toHaveBeenCalled();
      await act(async () => button(view, en.applicants.undo).click());
      expect(view.textContent).toContain('Sam');
      await act(async () => nativeAction('reject').click());
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(rejectApplication).toHaveBeenCalledWith(expect.anything(), 'second');
    });
  } finally {
    vi.useRealTimers();
  }
});
