// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, getHirePreview, hireApplication } from '@jeeker/api-client';
import { openAuthSessionAsync } from 'expo-web-browser';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import ConfirmHirePage from './src/ConfirmHire';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');

const mocks = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));

vi.mock('@jeeker/api-client', async (load) => ({
  ...(await load<typeof import('@jeeker/api-client')>()), getHirePreview: vi.fn(), hireApplication: vi.fn(),
}));
vi.mock('expo-router', () => ({
  useRouter: () => mocks.router,
  useLocalSearchParams: () => ({ id: 'job', applicationId: 'application' }),
}));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn() }));
vi.mock('expo-linking', () => ({ createURL: (path: string) => path }));
vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock('./src/components/Back', () => ({ Back: () => <a>Back</a> }));
vi.mock('./src/components/ScreenState', () => ({ LoadingState: () => null, RequestState: () => null }));
vi.mock('./src/Applicants', () => ({ ApplicantAvatar: () => null }));
vi.mock('./src/NotVerified', () => ({ NotVerified: () => null }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/signin/ui', () => ({
  useTheme: () => ({ colours: {} }),
  Screen: ({ children, action, toEnd }: { children: ReactNode; action?: ReactNode; toEnd?: boolean }) =>
    <main data-to-end={String(!!toEnd)}><section>{children}</section><footer>{action}</footer></main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  ErrorText: ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
}));

const preview = (price_cents: number) => ({
  price_cents,
  currency: 'ZAR' as const,
  worker: { id: 'worker', first_name: 'Lebo', photo_url: null, id_verified: true },
});

let view: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  view = document.createElement('div');
  root = createRoot(view);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.clearAllMocks();
});

async function open(price_cents = 150000) {
  vi.mocked(getHirePreview).mockResolvedValue(preview(price_cents));
  await act(async () => root.render(<ConfirmHirePage />));
}
const button = (label: string) => [...view.querySelectorAll('button')].find((item) => item.textContent === label)!;
const press = (label: string) => act(async () => button(label).click());

test.each([
  [150000, 'R1,500', 'R225', 'R1,725'],
  [15000, 'R150', 'R22.50', 'R172.50'],
])('the one main button stands in the bar and says the sum of the amounts (%i cents)', async (price, job, fee, total) => {
  await open(price);
  expect(view.querySelectorAll('button')).toHaveLength(1);
  expect(view.querySelector('footer')!.textContent).toBe(`Pay ${total}`);
  const content = view.querySelector('section')!.textContent;
  expect(content).toContain(`Worker receives${job}`);
  expect(content).toContain(`Jeeker fee (15%)${fee}`);
  expect(content).toContain(`You pay${total}`);
});

test('two quick taps send one request, then the payment page opens before the browser', async () => {
  let finish!: (result: Awaited<ReturnType<typeof hireApplication>>) => void;
  vi.mocked(hireApplication).mockReturnValue(new Promise((done) => { finish = done; }));
  await open();
  const pay = button('Pay R1,725');
  await act(async () => { pay.click(); pay.click(); });
  expect(hireApplication).toHaveBeenCalledOnce();
  expect(pay.disabled).toBe(true);
  expect(pay.textContent).toBe('Opening checkout…');
  await act(async () => finish({ booking: { id: 'booking' }, checkout_url: '/checkout' } as never));
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith({ pathname: '/bookings/[id]/payment', params: { id: 'booking' } });
  expect(openAuthSessionAsync).toHaveBeenCalledExactlyOnceWith('/checkout', 'bookings/booking/payment');
  expect(mocks.router.replace.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(openAuthSessionAsync).mock.invocationCallOrder[0]!);
});

test('a failed checkout shows its text at the end of the content, and Try again sends the same key', async () => {
  vi.mocked(hireApplication).mockRejectedValue(new ApiError(0, 'network_error', 'Offline'));
  await open();
  const screen = () => view.querySelector('main')!.getAttribute('data-to-end');
  expect(screen()).toBe('false');
  await press('Pay R1,725');
  const alert = view.querySelector('section [role="alert"]')!;
  expect(alert.textContent).toContain('Check your connection');
  expect(alert.nextElementSibling!.textContent).toBe('Back');
  expect(screen()).toBe('true');
  expect(view.querySelector('footer')!.textContent).toBe('Try again');
  await press('Try again');
  expect(hireApplication).toHaveBeenCalledTimes(2);
  expect(vi.mocked(hireApplication).mock.calls[1]![2]).toBe(vi.mocked(hireApplication).mock.calls[0]![2]);
});

test('a refusal that cannot be retried leaves no button and keeps the text', async () => {
  vi.mocked(hireApplication).mockRejectedValue(new ApiError(409, 'blocked', 'Blocked'));
  await open();
  await press('Pay R1,725');
  expect(view.querySelector('section [role="alert"]')).not.toBeNull();
  expect(view.querySelector('button')).toBeNull();
});
