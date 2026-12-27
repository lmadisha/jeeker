// @vitest-environment jsdom

import {
  ApiError, getBooking, getMe, getRecommendedJobs, getWorkerProfile, listBookings, listMyJobs, listNotifications, markNotificationsRead,
  updateDetails,
} from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { Booking, MeResponse, UserType } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import AddPhonePage from '../app/add-phone/page';
import AppShell from './AppShell';
import BasicDetails from './BasicDetails';
import { BookingDetailPage, MyBookingsPage } from './Bookings';
import ChooseRole from './ChooseRole';
import ForYou from './ForYou';
import { MeProvider } from './me';
import { MyJobsPage } from './MyJobs';
import MyProfile from './MyProfile';
import Notifications from './Notifications';
import { SessionProvider } from './session';
import Settings from './Settings';
import Phone from './signin/Phone';
import { readToken, writeSide, writeToken } from './token-storage';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  getBooking: vi.fn(), getMe: vi.fn(), getRecommendedJobs: vi.fn(), getWorkerProfile: vi.fn(), listBookings: vi.fn(),
  listMyJobs: vi.fn(), listNotifications: vi.fn(), markNotificationsRead: vi.fn(), updateDetails: vi.fn(),
}));
const { router, path } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() }, path: { value: '/' } }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => path.value, useParams: () => ({ id: 'booking-id' }) }));
vi.mock('./useChatVisible', () => ({ useChatVisible: () => true }));

const account = (types: UserType[], extra: Partial<MeResponse> = {}): MeResponse => ({
  id: 'user', types, level: 1, admin_level: null, suspended: false, details_complete: true,
  permissions: { 'account.verify_id': 'own' }, first_name: 'Lebo', photo_url: null, email: 'lebo@example.test',
  email_verified: true, phone: null, pendingEmail: null, ...extra,
});

let root: Root;
let container: HTMLElement;
const show = (page: ReactNode) => act(async () => root.render(<SessionProvider><MeProvider>{page}</MeProvider></SessionProvider>));
const hrefs = () => [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
const link = (href: string) => container.querySelector(`a[href="${href}"]`);
const buttons = (label: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent === label);
async function remount() {
  await act(async () => root.unmount());
  root = createRoot(container);
}

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.resetAllMocks();
  vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread: 0, next_cursor: null });
  vi.mocked(getRecommendedJobs).mockResolvedValue([]);
  vi.mocked(getWorkerProfile).mockResolvedValue({
    id: 'user', first_name: 'Lebo', photo_url: null, badges: { id_verified: false }, new_worker: true, offerings: [],
  });
  path.value = '/';
  writeToken('session');
  container = document.createElement('div');
  document.body.append(container); // A form is only submitted when it is in the document.
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test("a client's Profile has the first name, the gear and its rows, and no way back", async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  await show(<MyProfile />);
  expect(container.querySelector('h2')!.textContent).toBe('Lebo');
  expect(link('/settings')!.getAttribute('aria-label')).toBe('Settings');
  expect(hrefs()).toEqual(['/settings', '/verify-id', '/help', '/basic-details']);
  expect(getWorkerProfile).not.toHaveBeenCalled();
});

test("a worker's Profile has its rows and the public profile, without a Back button", async () => {
  vi.mocked(getMe).mockResolvedValue(account(['worker']));
  await show(<MyProfile />);
  expect(hrefs()).toEqual(['/settings', '/verify-id', '/applications', '/offerings', '/earnings', '/payout-account', '/help',
    '/basic-details', '/offerings/add', '/basic-details']);
  // The note belongs to the public profile. Clients do not see the rows.
  expect(container.textContent).toMatch(/Help.*This is what clients see\..*Lebo/);
  expect([...container.querySelectorAll('h1, h2')].filter((heading) => heading.textContent === 'Lebo')).toHaveLength(1);
  expect(container.textContent).toContain('New on Jeeker');
  expect(container.querySelectorAll('button')).toHaveLength(0);
});

test.each([
  ['level 1 with the permission', {}, true],
  ['level 2', { level: 2 as const }, false],
  ['no permission', { permissions: {} }, false],
])('Verify your ID on Profile and For you: %s', async (_, extra, offered) => {
  vi.mocked(getMe).mockResolvedValue(account(['worker'], extra));
  await show(<MyProfile />);
  expect(!!link('/verify-id')).toBe(offered);
  await remount();
  await show(<ForYou />);
  expect(!!link('/verify-id')).toBe(offered);
});

test('someone who is both has the same rows on either side, and the switch to the other', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client', 'worker']));
  const rows = () => [...container.querySelectorAll('ul')[0]!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  const shared = ['/verify-id', '/applications', '/offerings', '/earnings', '/payout-account', '/payments', '/help'];
  writeSide('client');
  await show(<MyProfile />);
  expect(rows()).toEqual([...shared, '/for-you']);
  expect(link('/for-you')!.textContent).toBe('Switch to finding work');
  await remount();
  writeSide('worker');
  await show(<MyProfile />);
  expect(rows()).toEqual([...shared, '/jobs']);
  expect(link('/jobs')!.textContent).toBe('Switch to hiring');
});

test('Profile that cannot load keeps the gear and offers a retry', async () => {
  vi.mocked(getMe).mockRejectedValue(new Error('offline'));
  await show(<MyProfile />);
  expect(link('/settings')).not.toBeNull();
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  await act(async () => buttons('Try again')[0]!.click());
  expect(container.textContent).toContain('Lebo');
});

test('Sign out is in Settings once, also when the settings cannot be loaded, and ends on /', async () => {
  // An error answer, not a dropped connection: that would leave the API "unreachable" for the tests after this one.
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: { code: 'internal_error' } }) })));
  await show(<Settings />);
  expect(buttons('Sign out')).toHaveLength(1);
  expect(link('/profile')!.textContent).toBe('Back');
  await act(async () => buttons('Sign out')[0]!.click());
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(readToken()).toBeNull();
});

test('My jobs shows Post a job while the list loads and after it failed', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  vi.mocked(listMyJobs).mockReturnValue(new Promise(() => {}));
  await show(<MyJobsPage />);
  expect(buttons('Post a job')).toHaveLength(1);
  expect(buttons('Post a job')[0]!.closest('.jk-phone-only')).not.toBeNull();
  await remount();
  vi.mocked(listMyJobs).mockRejectedValue(new Error('offline'));
  await show(<MyJobsPage />);
  expect(buttons('Post a job')).toHaveLength(1);
  await remount();
  vi.mocked(listMyJobs).mockResolvedValue([]);
  await show(<MyJobsPage />);
  expect(buttons('Post a job')).toHaveLength(1);
});

test('My jobs fills only Verify your ID for a client who cannot post yet', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  vi.mocked(listMyJobs).mockRejectedValue(new ApiError(403, 'id_not_verified', 'No'));
  await show(<MyJobsPage />);
  expect(buttons('Post a job')).toHaveLength(1);
  expect([...container.querySelectorAll('.jk-btn-primary')].map((b) => b.textContent)).toEqual([en.notVerified.action]);
});

test('My jobs has no Post a job for someone who is not a client', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['worker']));
  vi.mocked(listMyJobs).mockReturnValue(new Promise(() => {}));
  await show(<MyJobsPage />);
  expect(buttons('Post a job')).toHaveLength(0);
});

test('Bookings opens the list of the side, and an opened booking sets it', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client', 'worker']));
  vi.mocked(listBookings).mockResolvedValue([]);
  const booking = {
    id: 'booking-id', job_id: 'job', role: 'worker', status: 'completed', price_cents: 10000, currency: 'ZAR', contact: null,
    proof_photos: [], dispute: null, review: null, job: { title: 'Mow', starts_at: '2026-12-10T10:00:00Z', area: null, address: null },
    other_party: { id: 'client', first_name: 'Sam' },
  } as unknown as Booking;
  vi.mocked(getBooking).mockResolvedValue(booking);
  writeSide('client');
  const chosen = () => container.querySelector('[aria-pressed="true"]')!.textContent;
  path.value = '/bookings';
  await show(<MyBookingsPage />);
  expect(chosen()).toBe('Client');
  await remount();
  path.value = '/bookings/booking-id';
  await show(<BookingDetailPage />);
  await remount();
  path.value = '/bookings';
  await show(<MyBookingsPage />);
  expect(chosen()).toBe('Worker');
});

test('Role choice starts with the roles of a finished account and goes back to Profile', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  await show(<ChooseRole />);
  const pressed = [...container.querySelectorAll('[aria-pressed="true"] strong')].map((b) => b.textContent);
  expect(pressed).toEqual([en.roleClient]);
  await act(async () => buttons('Back')[0]!.click());
  expect(router.replace).toHaveBeenCalledWith('/profile');
});

test('Role choice during sign-up has no Back, and never an empty form while the account is unknown', async () => {
  vi.mocked(getMe).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(account([], { details_complete: false }));
  vi.mocked(listNotifications).mockReturnValue(new Promise(() => {}));
  await show(<ChooseRole />);
  expect(container.querySelector('[aria-pressed]')).toBeNull();
  await act(async () => buttons('Try again')[0]!.click());
  expect(container.querySelector('[aria-pressed]')).not.toBeNull();
  expect(buttons('Back')).toHaveLength(0);
});

test('Add phone has a Back, and the same form during sign-in has none', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['client']));
  await show(<AddPhonePage />);
  await act(async () => buttons('Back')[0]!.click());
  expect(router.back).toHaveBeenCalledOnce();
  await remount();
  await show(<Phone />);
  expect(buttons('Back')).toHaveLength(0);
});

test.each([
  ['from Profile', account(['client']), '/profile', 1],
  ['during sign-up', account(['client'], { details_complete: false }), '/', 0],
])('details saved %s return to the right page', async (_, me, href, backs) => {
  vi.mocked(getMe).mockResolvedValue(me);
  vi.mocked(updateDetails).mockResolvedValue(me);
  await show(<BasicDetails />);
  expect(buttons('Back')).toHaveLength(backs);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => container.querySelectorAll<HTMLInputElement>('input:not([type="file"])').forEach((input) => {
    setValue.call(input, 'Lebo');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }));
  if (!me.details_complete) {
    HTMLElement.prototype.scrollIntoView = () => {};
    const click = (find: () => HTMLElement) => act(async () => find().click());
    const option = (label: string) => () => [...container.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((item) => item.textContent === label)!;
    await click(() => container.querySelector<HTMLElement>('button[aria-haspopup="dialog"]')!);
    await click(option('1990'));
    await click(option('January 1990'));
    await click(() => container.querySelector<HTMLElement>('button[data-date^="1990-01"]:not(:disabled)')!);
  }
  await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  expect(router.replace).toHaveBeenCalledWith(href);
});

test('marking all notifications as read clears the count in the menu', async () => {
  vi.mocked(getMe).mockResolvedValue(account(['worker']));
  vi.mocked(listNotifications).mockResolvedValue({
    notifications: [{ id: '1', kind: 'hire', path: '/bookings/1', params: {}, read_at: null, created_at: '2026-12-11T11:00:00Z' }],
    unread: 1, next_cursor: null,
  });
  vi.mocked(markNotificationsRead).mockImplementation(async () => {
    vi.mocked(listNotifications).mockResolvedValue({ notifications: [], unread: 0, next_cursor: null });
  });
  path.value = '/notifications';
  await show(<AppShell><Notifications /></AppShell>);
  const item = () => container.querySelector('nav a[href="/notifications"]')!;
  expect(item().getAttribute('aria-label')).toBe('Notifications, 1 unread');
  expect(link('/for-you')!.textContent).not.toBe('');
  await act(async () => buttons('Mark all as read')[0]!.click());
  expect(item().getAttribute('aria-label')).toBeNull();
});
