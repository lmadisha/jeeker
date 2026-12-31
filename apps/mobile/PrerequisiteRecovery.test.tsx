// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, applyToJob, draftApplicationNote, getEarnings, getJobApplicants, getMe, getOpenJob, rejectApplication, setOfflineSession, setShortlisted } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { jobStartLabel, type JobApplicant, type MeResponse, type OpenJobDetail } from '@jeeker/shared';
import { act, useEffect, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import Applicants from './src/Applicants';
import ApplyToJob from './src/ApplyToJob';
import BrowseJobDetail from './src/BrowseJobDetail';
import BrowseJobs from './src/BrowseJobs';
import Earnings from './src/Earnings';
import { getDeviceLocation } from './src/location';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');
const navigation = vi.hoisted(() => ({ focused: true, push: vi.fn() }));

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  applyToJob: vi.fn(),
  draftApplicationNote: vi.fn(),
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
  FlatList: <Item,>({ data, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, renderItem, automaticallyAdjustKeyboardInsets }: {
    data?: Item[];
    keyExtractor: (item: Item) => string;
    ListHeaderComponent: ReactNode;
    ListEmptyComponent: ReactNode;
    ListFooterComponent: ReactNode;
    renderItem: (info: { item: Item }) => ReactNode;
    automaticallyAdjustKeyboardInsets?: boolean;
  }) => <div data-keyboard-insets={String(!!automaticallyAdjustKeyboardInsets)}>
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
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/location', () => ({ getDeviceLocation: vi.fn<typeof getDeviceLocation>(async () => ({ lat: -26, lng: 28 })) }));
const session = vi.hoisted(() => ({ offlineQueue: undefined as unknown }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session', offlineQueue: session.offlineQueue }) }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Field: ({ value, onChangeText }: { value: string; onChangeText: (value: string) => void }) =>
    <textarea value={value} onChange={(event) => onChangeText(event.target.value)} />,
  Screen: ({ children, action, toEnd }: { children: ReactNode; action?: ReactNode; toEnd?: boolean }) =>
    <main data-to-end={String(!!toEnd)}><div data-content>{children}</div>{action && <footer>{action}</footer>}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

const eligibleJob = {
  id: 'job',
  title: 'Set up chairs',
  starts_at: '2026-12-20T12:00:00Z',
  area: 'Gardens',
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
      expect(view.querySelector('[data-keyboard-insets="true"]')).not.toBeNull();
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
    .mockResolvedValueOnce({ paid_cents: 0, on_its_way_cents: 0, held_cents: 0, currency: 'ZAR', bookings: [] });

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

test('Earnings says whether money was sent, is on its way or could not be sent', async () => {
  const row = { client_first_name: null, paid_cents: 0, on_its_way_cents: 0, held_cents: 0, updated_at: '2026-12-01T10:00:00Z' };
  vi.mocked(getEarnings).mockResolvedValueOnce({
    currency: 'ZAR', paid_cents: 250000, on_its_way_cents: 70000, held_cents: 123456,
    bookings: [
      { ...row, booking_id: 'b1', job_title: 'Mow lawn', status: 'paid', paid_cents: 250000 },
      { ...row, booking_id: 'b2', job_title: 'Wash car', status: 'on_its_way', on_its_way_cents: 30000 },
      { ...row, booking_id: 'b3', job_title: 'Walk dog', status: 'payout_failed', on_its_way_cents: 40000 },
    ],
  });

  await withScreen(Earnings, async (view) => {
    expect(view.textContent).toContain('Sent to youR2,500On its wayR700Held for youR1,234.56');
    const textOf = (title: string) => Array.from(view.querySelectorAll('span'))
      .find((item) => item.textContent === title)!.parentElement!.parentElement!.textContent;
    expect(textOf('Mow lawn')).toContain('Sent: R2,500');
    expect(textOf('Wash car')).toContain('On its way: R300');
    expect(textOf('Walk dog')).toContain('Payout could not be sent');
    expect(textOf('Walk dog')).toContain('R400');
    expect(textOf('Walk dog')).not.toContain('On its way');
    expect(textOf('Walk dog')).not.toContain('Sent');
    expect(view.textContent).not.toContain('Released');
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

test('Apply keeps Send in the bar, and a failed send brings its text into view', async () => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue(eligibleJob);
  vi.mocked(applyToJob).mockRejectedValue(new ApiError(500, 'unknown', 'Failed'));

  await withScreen(ApplyToJob, async (view) => {
    const main = view.querySelector('main')!;
    expect(view.textContent).toContain('Set up chairsR100');
    expect(view.textContent).toContain(jobStartLabel(eligibleJob.starts_at));
    expect(view.textContent).toContain(' · Gardens');
    expect(view.querySelector('footer')!.textContent).toBe(en.browseJobs.sendApplication);
    expect(main.dataset.toEnd).toBe('false');
    await act(async () => button(view, en.browseJobs.sendApplication).click());
    expect(main.dataset.toEnd).toBe('true');
    expect(view.querySelector('footer')!.textContent).toBe(en.postJob.retry);
    const content = view.querySelector('[data-content]')!.textContent!;
    expect(content.endsWith(`${en.errors.unknown}${en.browseJobs.backToJob}`)).toBe(true);
    await act(async () => button(view, en.postJob.retry).click());
    expect(vi.mocked(applyToJob).mock.calls[0]![3]).toBe(vi.mocked(applyToJob).mock.calls[1]![3]);
  });
});

test('Apply asks to wait after too many changes, keeps the note and retries with the same key', async () => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue(eligibleJob);
  vi.mocked(applyToJob).mockRejectedValue(new ApiError(429, 'rate_limited', 'Too many changes.'));

  await withScreen(ApplyToJob, async (view) => {
    const field = view.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Kept note');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button(view, en.browseJobs.sendApplication).click());
    expect(view.textContent).toContain(en.errors.rate_limited);
    expect(view.querySelector('textarea')!.value).toBe('Kept note');
    await act(async () => button(view, en.postJob.retry).click());
    const [first, second] = vi.mocked(applyToJob).mock.calls;
    expect(second![3]).toBe(first![3]);
    expect(second![2]).toEqual({ note: 'Kept note' });
  });
});

test.each([
  ['applied', en.errors.already_applied],
  ['missing', en.browseJobs.notOpen],
  ['blocked', en.browseJobs.notOpen],
  ['loading', en.browseJobs.loadingDetail],
  ['queued', en.offlineQueue.applicationWaiting],
])('Apply has no button when the job is %s', async (state, instead) => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue({ ...eligibleJob, applied: state === 'applied' });
  if (state === 'missing') vi.mocked(getOpenJob).mockRejectedValue(new ApiError(404, 'not_found', 'No'));
  if (state === 'loading') vi.mocked(getOpenJob).mockReturnValue(new Promise(() => {}));
  vi.mocked(applyToJob).mockRejectedValue(new ApiError(409, 'job_not_open', 'No'));
  if (state === 'queued') {
    const snapshot = { waiting: [{ kind: 'apply', target: 'job' }], sent: [], refused: [] };
    session.offlineQueue = { subscribe: () => () => {}, getSnapshot: () => snapshot };
  }
  try {
    await withScreen(ApplyToJob, async (view) => {
      if (state === 'blocked') await act(async () => button(view, en.browseJobs.sendApplication).click());
      const send: string[] = [en.browseJobs.sendApplication, en.browseJobs.sendingApplication, en.postJob.retry];
      expect([...view.querySelectorAll('button')].filter((item) => send.includes(item.textContent!))).toEqual([]);
      expect(view.querySelector('footer')).toBeNull();
      expect(view.textContent).toContain(instead);
    });
  } finally {
    session.offlineQueue = undefined;
  }
});

test.each([false, true])('a loaded closed job has no Send button (applied: %s)', async (applied) => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue({ ...eligibleJob, applications_closed: true, applied, application_id: applied ? 'application' : undefined });

  await withScreen(ApplyToJob, async (view) => {
    expect(view.textContent).toContain(applied ? en.errors.already_applied : en.errors.applications_closed);
    expect(view.textContent).not.toContain(applied ? en.errors.applications_closed : en.errors.already_applied);
    expect(button(view, en.browseJobs.sendApplication)).toBeUndefined();
    if (applied) {
      expect([...view.querySelectorAll('a')].some((link) => link.textContent === en.chat.message)).toBe(true);
    } else {
      expect(button(view, en.screenState.browseJobs)).toBeDefined();
    }
  });
});

test.each(['applications_closed', 'already_applied'] as const)('a 409 draft response for %s removes Send', async (code) => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue(eligibleJob);
  vi.mocked(draftApplicationNote).mockRejectedValue(new ApiError(409, code, 'No'));

  await withScreen(ApplyToJob, async (view) => {
    await act(async () => button(view, en.browseJobs.draftNote).click());
    expect(view.textContent).toContain(en.errors[code]);
    expect(view.textContent).not.toContain(en.browseJobs.draftNoteFailed);
    expect(button(view, en.browseJobs.sendApplication)).toBeUndefined();
  });
});

test('Apply shows a disabled Sending application in the bar while the send runs', async () => {
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(getOpenJob).mockResolvedValue(eligibleJob);
  vi.mocked(applyToJob).mockReturnValue(new Promise(() => {}));

  await withScreen(ApplyToJob, async (view) => {
    await act(async () => button(view, en.browseJobs.sendApplication).click());
    const sending = view.querySelector<HTMLButtonElement>('footer button')!;
    expect(sending.textContent).toBe(en.browseJobs.sendingApplication);
    expect(sending.disabled).toBe(true);
  });
});

test.each([
  [{ applications_closed: true }, false, en.errors.applications_closed],
  [{ applications_closed: true, applied: true }, false, en.errors.already_applied],
  [{ applied: true }, false, en.errors.already_applied],
  [{}, true, undefined],
])('job detail shows the price under the title, with Apply in the bar unless applied or closed (%o)', async (change, apply, message) => {
  vi.mocked(getOpenJob).mockResolvedValue({ ...eligibleJob, ...change, distance_m: 0, workers_needed: 1, client_rating: null });
  await withScreen(BrowseJobDetail, async (view) => {
    expect(view.querySelector('h1')!.nextElementSibling!.textContent).toBe('R100');
    expect(view.textContent!.split('R100')).toHaveLength(2);
    expect(view.textContent).toContain(jobStartLabel(eligibleJob.starts_at));
    expect(view.querySelector('footer a[href="/browse/job/apply"]') !== null).toBe(apply);
    for (const text of [en.errors.applications_closed, en.errors.already_applied]) {
      expect(view.textContent!.includes(text)).toBe(text === message);
    }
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
