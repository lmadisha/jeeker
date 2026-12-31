// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, getHirePreview, getJob, getMe, getPaymentReceipt, getRecommendedJobs, getWorkerProfile, listCategories, listMyJobs, listMyOfferings, pollBooking, saveOffering, setRoles, updateDetails, updateJob } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { jobStartLabel, type JobDetail, type MeResponse, type OpenJobCard, type RecommendedJobCard, type WorkerProfile } from '@jeeker/shared';
import { fireEvent, getByLabelText, queryByLabelText } from '@testing-library/dom';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import AddPhone from './app/add-phone';
import BasicDetailsRoute from './app/basic-details';
import ChooseRole from './app/choose-role';
import { RequestState } from './src/components/ScreenState';
import ConfirmHirePage from './src/ConfirmHire';
import ForYou from './src/ForYou';
import { JobDetailPage, MyJobsPage } from './src/MyJobs';
import MyProfile from './src/MyProfile';
import { AddCategoryPage, EditOfferingPage, MyOfferingsPage } from './src/Offerings';
import PaymentWaiting from './src/PaymentWaiting';
import { PaymentReceiptPage } from './src/Payments';
import Phone from './src/signin/Phone';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({
  me: undefined as unknown,
  side: 'worker' as string,
  behind: true,
  focused: true,
  stack: ['(tabs)'] as string[],
  router: { push: vi.fn(), navigate: vi.fn(), replace: vi.fn(), back: vi.fn(), dismissTo: vi.fn(), canGoBack: () => true },
  reload: vi.fn(),
  fontScale: 1,
}));

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  getHirePreview: vi.fn(), getJob: vi.fn(), getMe: vi.fn(), updateDetails: vi.fn(), getPaymentReceipt: vi.fn(), getRecommendedJobs: vi.fn(), getWorkerProfile: vi.fn(),
  listCategories: vi.fn(), listMyJobs: vi.fn(), listMyOfferings: vi.fn(), pollBooking: vi.fn(), saveOffering: vi.fn(), setRoles: vi.fn(), updateJob: vi.fn(),
}));
vi.mock('expo-router', async () => {
  const { isValidElement, useEffect } = await import('react');
  return {
    Link: ({ children, href, dismissTo, asChild }: { children: ReactNode; href: unknown; dismissTo?: boolean; asChild?: boolean }) => {
      // Expo Router throws on this too: it cannot merge an array of styles into the child.
      if (asChild && isValidElement<{ style?: unknown }>(children) && Array.isArray(children.props.style)) throw new Error('Link asChild: style is an array');
      return <a data-href={String(href)} data-dismiss={String(!!dismissTo)}>{children}</a>;
    },
    Redirect: () => null,
    useRouter: () => ({ ...mocks.router, canGoBack: () => mocks.behind }),
    useNavigation: () => ({ getState: () => ({ routes: mocks.stack.map((name) => ({ name })) }) }),
    useIsFocused: () => mocks.focused,
    useLocalSearchParams: () => ({ id: 'id', applicationId: 'application', categoryId: 'events' }),
    useFocusEffect: (callback: () => void | (() => void)) => { useEffect(() => callback(), [callback]); },
  };
});
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-image-manipulator', () => ({}));
vi.mock('expo-constants', () => ({ default: {}, ExecutionEnvironment: {} }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: () => null, useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn() }));
vi.mock('expo-linking', () => ({ createURL: (path: string) => path }));
vi.mock('react-native', () => ({
  Alert: {},
  Image: () => null,
  AppState: { addEventListener: () => ({ remove() {} }) },
  FlatList: ({ ListHeaderComponent, ListFooterComponent, data, renderItem, keyExtractor }: {
    ListHeaderComponent?: ReactNode; ListFooterComponent?: ReactNode; data?: OpenJobCard[];
    renderItem?: (row: { item: OpenJobCard }) => ReactNode; keyExtractor?: (item: OpenJobCard) => string;
  }) => <div>{ListHeaderComponent}{data?.map((item) => <div key={keyExtractor?.(item)}>{renderItem?.({ item })}</div>)}{ListFooterComponent}</div>,
  Pressable: ({ children, onPress, accessibilityRole, accessibilityLabel, accessibilityState }: {
    children: ReactNode; onPress?: () => void; accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: { checked?: boolean };
  }) => <div data-pressable role={accessibilityRole} aria-label={accessibilityLabel} aria-checked={accessibilityState?.checked} onClick={onPress}>{children}</div>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StyleSheet: { hairlineWidth: 1 },
  Text: ({ children, numberOfLines, accessibilityRole, style }: {
    children: ReactNode; numberOfLines?: number; accessibilityRole?: string; style?: { minWidth?: number | string };
  }) => <span data-lines={numberOfLines} role={accessibilityRole} data-min-width={style?.minWidth}>{children}</span>,
  View: ({ children, style }: { children?: ReactNode; style?: { flexWrap?: string } }) => <div data-wrap={style?.flexWrap}>{children}</div>,
  useWindowDimensions: () => ({ fontScale: mocks.fontScale }),
}));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null }));
vi.mock('./src/Icon', () => ({ default: ({ name }: { name: string }) => <i data-icon={name} /> }));
vi.mock('./src/me', () => ({
  useMe: () => ({
    me: mocks.me, side: mocks.side, unread: 0, setSide: () => {}, refreshUnread: () => {},
    reload: mocks.reload,
  }),
  useCompleteAccount: () => !!(mocks.me as { complete?: boolean } | undefined)?.complete,
}));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/connectivity', () => ({ useOffline: () => false }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session', phone: '', startPin: () => {} }) }));
vi.mock('./src/components/DateField', () => ({ DateField: () => null }));
vi.mock('./src/components/Select', () => ({ Select: () => null, default: () => null }));
vi.mock('./src/OfferingMedia', () => ({ OfferingMediaEditor: () => null, OfferingMediaGrid: () => null }));
vi.mock('./src/location', () => ({ getDeviceLocation: vi.fn() }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled, quiet }: { label: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) =>
    <button disabled={disabled} className={quiet ? 'quiet' : undefined} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Field: ({ label, value, onChangeText }: { label: string; value: string; onChangeText?: (value: string) => void }) =>
    <input aria-label={label} value={value} onChange={(event) => onChangeText?.(event.target.value)} />,
  PageScroll: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Screen: ({ children, action }: { children: ReactNode; action?: ReactNode }) => <main>{children}{action}</main>,
  ThemedSwitch: () => null,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

const account = (change: object = {}) => ({
  id: 'me', first_name: 'Lebo', types: ['worker'], level: 1, permissions: { 'account.verify_id': 'own' },
  suspended: false, details_complete: true, email: 'l@example.test', complete: true, ...change,
}) as unknown as MeResponse;
const worker: WorkerProfile = {
  id: 'me', first_name: 'Lebo', photo_url: 'photo', badges: { id_verified: false }, new_worker: true, offerings: [],
};
let view: HTMLElement;
let root: ReturnType<typeof createRoot>;

async function mount(node: ReactNode, me: MeResponse | undefined = account()) {
  mocks.me = me;
  mocks.reload.mockResolvedValue(me);
  view = document.createElement('div');
  root = createRoot(view);
  await act(async () => root.render(node));
}
const all = () => [...view.querySelectorAll<HTMLElement>('button, [data-pressable]')];
const texts = () => all().map((item) => item.textContent);
const press = (label: string) => act(async () => all().find((item) => item.textContent === label)!.click());
const count = (label: string) => texts().filter((text) => text === label).length;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  mocks.behind = true;
  mocks.focused = true;
  mocks.side = 'worker';
  mocks.stack = ['(tabs)'];
  mocks.fontScale = 1;
  vi.mocked(getWorkerProfile).mockResolvedValue(worker);
});
afterEach(() => act(async () => root.unmount()));

const workerRows = [en.myApplications.title, en.offerings.title, en.earnings.title, en.payoutAccount.title];

test('a client sees first name, gear, rows and Edit details', async () => {
  await mount(<MyProfile />, account({ types: ['client'] }));
  expect(view.textContent).toContain('Lebo');
  expect(view.querySelector(`[aria-label="${en.settings.title}"]`)).not.toBeNull();
  expect(texts().filter(Boolean)).toEqual([en.verifyId.title, en.push.account, en.help.title, en.myProfile.editDetails]);
  expect(getWorkerProfile).not.toHaveBeenCalled();
});

test('a worker sees the rows and the public profile, with no Back inside it', async () => {
  await mount(<MyProfile />);
  expect(texts().filter(Boolean)).toEqual([en.verifyId.title, ...workerRows, en.push.account, en.help.title,
    en.myProfile.addCategory, en.myProfile.editDetails]);
  expect(view.textContent).toContain(en.workerProfile.noCategories);
  // The name is in the public profile only, and the note stands right above that.
  const page = view.textContent!;
  expect(page.indexOf(en.myProfile.note)).toBeGreaterThan(page.indexOf(en.help.title));
  expect(page.indexOf('Lebo')).toBeGreaterThan(page.indexOf(en.myProfile.note));
  await press(en.earnings.title);
  expect(mocks.router.navigate).toHaveBeenLastCalledWith('/earnings');
});

test.each(['client', 'worker'])('someone who is both sees the same rows on the %s side, and can switch', async (side) => {
  mocks.side = side;
  await mount(<MyProfile />, account({ types: ['client', 'worker'] }));
  for (const row of [...workerRows, en.payments.title]) expect(texts()).toContain(row);
  await press(side === 'client' ? en.nav.toWorker : en.nav.toClient);
  expect(mocks.router.navigate).toHaveBeenLastCalledWith(side === 'client' ? '/for-you' : '/jobs');
});

test.each([[account(), true], [account({ level: 2 }), false], [account({ permissions: {} }), false]])(
  'Verify your ID shows only to someone who may still verify (%#)', async (me, offered) => {
    vi.mocked(getRecommendedJobs).mockResolvedValue([]);
    await mount(<MyProfile />, me);
    expect(texts().includes(en.verifyId.title)).toBe(offered);
    await act(async () => root.unmount());
    await mount(<ForYou />, me);
    expect(!!view.querySelector('[data-href="/verify-id"]')).toBe(offered);
  });

test.each(['needed', 'pending', 'approved', 'none', 'saved'] as const)('For you shows certificate actions for %s requirements', async (status) => {
  const name = 'First aid $& certificate';
  const savedJob = {
    id: 'job', title: 'Set out tables', starts_at: '2030-01-01T08:00:00Z', category_name: 'Events',
    price_cents: 25000, currency: 'ZAR', distance_m: 0, urgent: false,
    reason: { source: 'rules', code: 'near_you', params: { distance_m: 0 } },
  } as const;
  // An older cached row predates the required requirements field.
  vi.mocked(getRecommendedJobs).mockResolvedValue(status === 'saved' ? [savedJob as RecommendedJobCard] : [{
    ...savedJob, requirements: status === 'none' ? [] : [{ id: 'first-aid', name, status }],
  }]);
  await mount(<ForYou />);
  const jobLink = view.querySelector('a[data-href="[object Object]"]')!;
  const certificates = view.querySelector('a[data-href="/certificates"]');
  expect(jobLink.textContent).toContain(savedJob.title);
  if (status === 'needed' || status === 'pending') {
    const label = status === 'needed' ? en.browseJobs.requirementNeeded : en.browseJobs.requirementPending;
    expect(jobLink.textContent?.endsWith(`${name}: ${label}`)).toBe(true);
    expect(certificates?.textContent).toBe(en.browseJobs.manageCertificates);
    expect(jobLink.nextElementSibling).toBe(certificates);
  } else {
    expect(jobLink.textContent).not.toContain(name);
    expect(certificates).toBeNull();
  }
});

const row = {
  id: 'job', title: 'Set out tables', starts_at: new Date(2030, 0, 1, 8).toISOString(), category_name: 'Events',
  price_cents: 25000, currency: 'ZAR', distance_m: 4000, urgent: true, area: 'Gardens', requirements: [],
} as const;

test('a row is one link that reads title, price, details and reason, with the reason on one line', async () => {
  vi.mocked(getRecommendedJobs).mockResolvedValue([
    { ...row, reason: { source: 'ai', text: 'Matches your table work' } } as unknown as RecommendedJobCard,
  ]);
  await mount(<ForYou />);
  const link = view.querySelector('a[data-href="[object Object]"]')!;
  expect(link.querySelectorAll('[data-pressable]')).toHaveLength(1);
  expect(link.querySelector('[data-pressable]')!.getAttribute('role')).toBe('link');
  expect(link.querySelector('[data-icon="spark"]')).not.toBeNull();
  expect(link.textContent).toBe(`Set out tablesR250${en.browseJobs.urgent} · ${jobStartLabel(row.starts_at)} · 4 km · GardensSuggested: Matches your table work`);
  expect(link.querySelector('[role="header"]')!.textContent).toBe('Set out tables');
  expect(link.querySelector('[data-lines="1"]')!.textContent).toBe('Suggested: Matches your table work');
});

test('enlarged text lets the reason wrap, and a saved card without a suburb draws', async () => {
  mocks.fontScale = 2;
  const old = { ...row, area: undefined, requirements: undefined };
  vi.mocked(getRecommendedJobs).mockResolvedValue([
    { ...old, reason: { source: 'rules', code: 'near_you', params: { distance_m: 4000 } } } as unknown as RecommendedJobCard,
  ]);
  await mount(<ForYou />);
  const link = view.querySelector('a[data-href="[object Object]"]')!;
  expect(link.textContent).toContain('4 kmClose to you');
  expect(link.querySelector('[data-lines]')).toBeNull();
  expect(link.querySelector('[data-icon]')).toBeNull();
});

// The price goes below a title that would get less than this.
test.each([[1, '126'], [1.25, '157.5'], [1.5, '100%'], [2, '100%']])(
  'at text size %s the title of a job gets at least %s of its row', async (scale, room) => {
    mocks.fontScale = scale;
    vi.mocked(getRecommendedJobs).mockResolvedValue([
      { ...row, reason: { source: 'ai', text: 'Matches your table work' } } as unknown as RecommendedJobCard,
    ]);
    await mount(<ForYou />);
    const title = view.querySelector('a[data-href="[object Object]"] [role="header"]')!;
    const heading = title.parentElement!;
    expect(heading.getAttribute('data-wrap')).toBe('wrap');
    expect(title.getAttribute('data-min-width')).toBe(room);
    expect([...heading.children].map((child) => child.textContent)).toEqual(['Set out tables', 'R250']);
  });

const clientJob: JobDetail = {
  ...row, id: 'id', category_id: 'events', created_at: '2026-12-08T00:00:00Z', location: { lat: -26, lng: 28 },
  status: 'open', description: 'Tables', address: '1 Long Street', workers_needed: 1, applicant_count: 0, has_booking: false,
};

test('the amounts on the client job page are in rows that may wrap', async () => {
  vi.mocked(getJob).mockResolvedValue(clientJob);
  await mount(<JobDetailPage />, account({ types: ['client'] }));
  for (const label of [en.postJob.workerGets, en.postJob.fee, en.postJob.total]) {
    const name = [...view.querySelectorAll('span')].find((span) => span.textContent === label);
    expect(name?.parentElement?.getAttribute('data-wrap')).toBe('wrap');
  }
});

test.each([
  { job: { applicant_cap: 3 }, showsLimit: true, reached: true },
  { job: { applicant_cap: 3, applicant_count: 2 }, showsLimit: true, reached: false },
  { job: { applicant_cap: 3, has_booking: true }, showsLimit: true, reached: false },
  { job: { applicant_cap: 3, status: 'in_review' as const }, showsLimit: true, reached: false },
  { job: {}, showsLimit: false, reached: false },
])('the job page shows the limit, and says when it is reached ($job)', async ({ job, showsLimit, reached }) => {
  vi.mocked(getJob).mockResolvedValue({ ...clientJob, applicant_count: 3, ...job });
  await mount(<JobDetailPage />, account({ types: ['client'] }));
  expect(view.textContent?.includes('Applicant limit: 3')).toBe(showsLimit);
  expect(view.textContent?.includes('This job has reached its limit and takes no more applications. To get more, change the limit in Edit job.')).toBe(reached);
});

test('editing a job shows the saved limit and sends null when it is emptied', async () => {
  vi.mocked(getJob).mockResolvedValue({ ...clientJob, applicant_cap: 20 });
  vi.mocked(updateJob).mockResolvedValue({ ...clientJob, applicant_cap: null });
  await mount(<JobDetailPage />, account({ types: ['client'] }));
  await press(en.myJobs.edit);
  await press(en.postJob.next);
  const limit = getByLabelText<HTMLInputElement>(view, 'Applicant limit');
  expect(limit.value).toBe('20');
  await act(async () => { fireEvent.input(limit, { target: { value: '' } }); });
  await press(en.myJobs.save);
  expect(vi.mocked(updateJob).mock.calls[0]?.[2]).toEqual({ applicant_cap: null });
});

test('each step of the job form is a new page, so it opens at the top', async () => {
  vi.mocked(getJob).mockResolvedValue(clientJob);
  await mount(<JobDetailPage />, account({ types: ['client'] }));
  await press(en.myJobs.edit);
  const page = view.querySelector('main > div');
  expect(page?.textContent).toContain(en.myJobs.edit);
  await press(en.postJob.next);
  expect(view.querySelector('main > div')?.textContent).toContain(en.postJob.priceTitle);
  expect(view.querySelector('main > div')).not.toBe(page);
});

test('Profile offers a retry when the account cannot be loaded, with the gear', async () => {
  mocks.reload.mockRejectedValueOnce(new ApiError(500, 'unknown', 'Failed'));
  view = document.createElement('div');
  root = createRoot(view);
  await act(async () => root.render(<MyProfile />));
  expect(view.querySelector(`[aria-label="${en.settings.title}"]`)).not.toBeNull();
  mocks.reload.mockResolvedValue(account());
  await press(en.screenState.retry);
  expect(view.textContent).toContain('Lebo');
});

test('Profile keeps its rows when a later refresh fails', async () => {
  await mount(<MyProfile />);
  mocks.focused = false;
  await act(async () => root.render(<MyProfile />));
  mocks.reload.mockRejectedValue(new ApiError(0, 'network_error', 'Offline'));
  mocks.focused = true;
  await act(async () => root.render(<MyProfile />));
  expect(mocks.reload).toHaveBeenCalledTimes(2);
  expect(texts()).toContain(en.earnings.title);
});

test('My jobs shows one Post a job while it loads, after it failed and with a list', async () => {
  const client = account({ types: ['client'] });
  vi.mocked(listMyJobs).mockReturnValueOnce(new Promise(() => {}));
  await mount(<MyJobsPage />, client);
  expect(count(en.signIn.postJob)).toBe(1);
  for (const answer of [() => Promise.reject(new ApiError(500, 'unknown', 'Failed')), () => Promise.resolve([])]) {
    await act(async () => root.unmount());
    vi.mocked(listMyJobs).mockImplementationOnce(answer);
    await mount(<MyJobsPage />, client);
    expect(count(en.signIn.postJob)).toBe(1);
  }
  await act(async () => root.unmount());
  vi.mocked(listMyJobs).mockRejectedValueOnce(new ApiError(403, 'permission_denied', 'No'));
  await mount(<MyJobsPage />, account());
  expect(count(en.signIn.postJob)).toBe(0);
});

test('My jobs fills only Verify your ID for a client who cannot post yet', async () => {
  vi.mocked(listMyJobs).mockRejectedValueOnce(new ApiError(403, 'id_not_verified', 'No'));
  await mount(<MyJobsPage />, account({ types: ['client'] }));
  expect(count(en.signIn.postJob)).toBe(1);
  expect([...view.querySelectorAll('button:not(.quiet)')].map((b) => b.textContent)).toEqual([en.notVerified.action]);
});

test('My categories and a category go back with one Back each', async () => {
  vi.mocked(listMyOfferings).mockResolvedValue([]);
  await mount(<MyOfferingsPage />);
  await press(en.push.back);
  expect(mocks.router.back).toHaveBeenCalledOnce();
  expect(mocks.router.push).not.toHaveBeenCalled();
});

const categoryRequirements = ['First aid', 'Safety $& certificate'];
const certificates = 'Certificates needed: First aid, Safety $& certificate';
const certificateHint = 'After you save, add them under Certificates. You can apply for these jobs once they are approved.';

test('W-10 lists required certificates in the row and its accessibility label', async () => {
  vi.mocked(listMyOfferings).mockResolvedValue([]);
  vi.mocked(listCategories).mockResolvedValue([
    { id: 'events', name: 'Events', needs_review: true, requirements: categoryRequirements },
    { id: 'mow', name: 'Mowing', needs_review: false, requirements: [] },
  ]);
  await mount(<AddCategoryPage />);
  const label = `Events. ${certificates}. ${en.offerings.needsReview}`;
  const row = all().find((item) => item.textContent?.startsWith('Events'));
  expect(row?.textContent ?? '').toContain(certificates);
  expect(row?.getAttribute('aria-label')).toBe(label);
  expect(view.querySelector('[aria-label="Mowing"]')?.textContent).toBe('Mowing');
});

test.each([true, false])('W-11 shows certificate guidance when a new category requires it (%s)', async (required) => {
  vi.mocked(listMyOfferings).mockResolvedValue([]);
  vi.mocked(listCategories).mockResolvedValue([
    { id: 'events', name: 'Events', needs_review: false, requirements: required ? categoryRequirements : [] },
  ]);
  await mount(<EditOfferingPage />);
  expect(view.textContent?.includes(certificates)).toBe(required);
  expect(view.textContent?.includes(certificateHint)).toBe(required);
});

test.each([
  ['below it', ['(tabs)', 'offerings/index', 'offerings/[categoryId]'], true],
  ['not in the stack', ['(tabs)', 'offerings/[categoryId]'], false],
])('saving a category with My categories %s', async (_, stack, returnsToList) => {
  mocks.stack = stack;
  vi.mocked(listMyOfferings).mockResolvedValue([{
    id: 'offering', category_id: 'events', category_name: 'Events', rate_cents: 10000, currency: 'ZAR',
    base_location: { lat: -26, lng: 28 }, max_distance_km: 10, availability: { days: ['mon'] }, is_active: true, media: [],
  } as never]);
  vi.mocked(listCategories).mockResolvedValue([]);
  vi.mocked(saveOffering).mockResolvedValue(undefined as never);
  await mount(<EditOfferingPage />);
  expect(view.textContent).not.toContain('Certificates needed:');
  expect(view.textContent).not.toContain(certificateHint);
  await press(en.offerings.save);
  expect(saveOffering).toHaveBeenCalledOnce();
  expect(mocks.router.dismissTo.mock.calls).toEqual(returnsToList ? [['/offerings']] : []);
  expect(mocks.router.back).toHaveBeenCalledTimes(returnsToList ? 0 : 1);
});

test('a receipt returns to the Payments tab', async () => {
  vi.mocked(getPaymentReceipt).mockReturnValue(new Promise(() => {}));
  await mount(<PaymentReceiptPage />);
  expect(view.querySelector('[data-href="/payments"]')!.getAttribute('data-dismiss')).toBe('true');
});

test.each([true, false])('Back on Confirm hire adds no page (something behind: %s)', async (behind) => {
  mocks.behind = behind;
  vi.mocked(getHirePreview).mockReturnValue(new Promise(() => {}));
  await mount(<ConfirmHirePage />);
  await press(en.push.back);
  if (behind) expect(mocks.router.back).toHaveBeenCalledOnce();
  else expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/');
  expect(mocks.router.push).not.toHaveBeenCalled();
  expect(mocks.router.navigate).not.toHaveBeenCalled();
});

test.each([{}, { timedOut: true }, { offline: true }])('payment waiting shows View booking (%o)', async (snapshot) => {
  vi.mocked(pollBooking).mockImplementation((_, update) => {
    update(snapshot);
    return () => {};
  });
  await mount(<PaymentWaiting />);
  await press(en.bookings.bookingLink);
  expect(mocks.router.dismissTo).toHaveBeenCalledExactlyOnceWith({ pathname: '/bookings/[id]', params: { id: 'id' } });
});

test('role choice has the roles of the account chosen, and returns where it was opened from', async () => {
  vi.mocked(setRoles).mockResolvedValue(account({ types: ['client'] }));
  await mount(<ChooseRole />, account({ types: ['client'] }));
  expect([...view.querySelectorAll('[aria-checked="true"]')].map((item) => item.textContent)).toEqual([expect.stringContaining(en.roleClient)]);
  expect(count(en.push.back)).toBe(1);
  await press(en.roleContinue);
  expect(mocks.router.back).toHaveBeenCalledOnce();
  // Once to open the form and once so that the menu has the new roles.
  expect(mocks.reload).toHaveBeenCalledTimes(2);
});

test('role choice during sign-up has no Back and goes to /', async () => {
  vi.mocked(setRoles).mockResolvedValue(account({ types: ['client'] }));
  await mount(<ChooseRole />, account({ types: [] }));
  expect(count(en.push.back)).toBe(0);
  await act(async () => (view.querySelector<HTMLElement>('[aria-checked]')!).click());
  await press(en.roleContinue);
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/');
});

test.each(['complete', 'cached'] as const)('edits details from Profile with a %s account response', async (initial) => {
  const saved = account({ surname: 'Nkosi' });
  let finish: (me: MeResponse) => void = () => {};
  vi.mocked(getMe).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  vi.mocked(updateDetails).mockResolvedValueOnce(saved);
  await mount(<BasicDetailsRoute />, initial === 'complete' ? saved : account({ first_name: undefined }));
  const field = (label: string) => getByLabelText<HTMLInputElement>(view, label);

  expect(field(en.details.firstName).value).toBe(initial === 'complete' ? 'Lebo' : '');
  expect(field(en.details.surname).value).toBe(initial === 'complete' ? 'Nkosi' : '');
  expect(count(en.push.back)).toBe(1);
  if (initial === 'complete') {
    expect(queryByLabelText(view, en.details.dateOfBirth)).toBeNull();
    expect(view.textContent).toContain('Your date of birth is saved and cannot be changed.');
  }

  await act(async () => { fireEvent.input(field(en.details.firstName), { target: { value: 'Lebogang' } }); });
  await act(async () => finish(saved));
  expect(field(en.details.firstName).value).toBe('Lebogang');
  expect(field(en.details.surname).value).toBe('Nkosi');
  expect(queryByLabelText(view, en.details.dateOfBirth)).toBeNull();
  expect(view.textContent).toContain('Your date of birth is saved and cannot be changed.');
  mocks.reload.mockReturnValueOnce(new Promise(() => {}));
  await press(en.details.save);
  expect(updateDetails).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    firstName: 'Lebogang', surname: 'Nkosi',
  }, expect.any(String));
  expect(mocks.reload).toHaveBeenCalledOnce();
  expect(mocks.router.back).toHaveBeenCalledOnce();
});

test('details during sign-up start empty, require all three fields and go to /', async () => {
  const blank = account({ complete: false, details_complete: false, first_name: null, surname: null });
  vi.mocked(getMe).mockResolvedValueOnce(blank);
  vi.mocked(updateDetails).mockResolvedValueOnce(account());
  await mount(<BasicDetailsRoute />, blank);
  expect(count(en.push.back)).toBe(0);
  const save = all().find((item) => item.textContent === en.details.save) as HTMLButtonElement;
  for (const [label, value] of [
    [en.details.firstName, 'Lebo'], [en.details.surname, 'Nkosi'], [en.details.dateOfBirth, '2000-05-17'],
  ]) {
    const input = getByLabelText<HTMLInputElement>(view, label);
    expect(input.value).toBe('');
    expect(save.disabled).toBe(true);
    await act(async () => { fireEvent.input(input, { target: { value } }); });
  }
  await press(en.details.save);
  expect(updateDetails).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    firstName: 'Lebo', surname: 'Nkosi', dateOfBirth: '2000-05-17',
  }, expect.any(String));
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/');
});

test('adding a phone number has a Back, and signing in has none', async () => {
  await mount(<AddPhone />);
  await press(en.push.back);
  expect(mocks.router.back).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
  await mount(<Phone />);
  expect(count(en.push.back)).toBe(0);
});

test('a refusal for too many requests shows our own text', async () => {
  await mount(<RequestState error={new ApiError(429, 'rate_limited', 'Too many changes.')} retry={() => {}} />);
  expect(view.textContent).toContain(en.errors.rate_limited);
  expect(view.textContent).not.toContain('Too many changes.');
});
