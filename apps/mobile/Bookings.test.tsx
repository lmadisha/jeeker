// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { ApiError, confirmBooking, getBooking, getMe, listBookings, markDone, resumeCheckout } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { Booking, MeResponse } from '@jeeker/shared';
import { openBrowserAsync } from 'expo-web-browser';
import { act, type ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { BookingDetailPage, MyBookingsPage } from './src/Bookings';

// Use the existing web test renderer without adding a mobile runtime dependency.
const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client');

const { appState, platform, push } = vi.hoisted(() => ({
  appState: { addEventListener: vi.fn() },
  platform: { OS: 'ios' },
  push: vi.fn(),
}));
vi.mock('@jeeker/api-client', async (load) => {
  const actual = await load<typeof import('@jeeker/api-client')>();
  return {
    ...actual,
    confirmBooking: vi.fn(),
    getBooking: vi.fn(),
    getMe: vi.fn(),
    listBookings: vi.fn(),
    resumeCheckout: vi.fn(),
    markDone: vi.fn(),
  };
});
vi.mock('expo-router', () => ({
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: 'booking-id' }),
  useRouter: () => ({ push }),
}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('./src/compressPhoto', () => ({ compressPhoto: vi.fn() }));
vi.mock('expo-web-browser', () => ({
  openBrowserAsync: vi.fn(),
  WebBrowserResultType: { OPENED: 'opened' },
}));
vi.mock('react-native', () => ({
  AppState: appState,
  Platform: platform,
  Pressable: ({ children, onPress, accessibilityState }: {
    children: ReactNode; onPress: () => void; accessibilityState?: { selected?: boolean };
  }) => <button onClick={onPress} aria-pressed={accessibilityState?.selected}>{children}</button>,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Image: 'img',
  Text: 'span',
  View: 'div',
}));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button disabled={disabled} onClick={onPress}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>,
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
  useTheme: () => ({ colours: {} }),
}));

const booking: Booking = {
  id: 'booking-id',
  job_id: 'job-id',
  role: 'client',
  status: 'awaiting_payment',
  price_cents: 10000,
  fee_cents: 1500,
  total_cents: 11500,
  currency: 'ZAR',
  expires_at: null,
  funded_at: null,
  marked_done_at: null,
  auto_release_at: null,
  proof_photos: [],
  job: { title: 'Set up chairs', starts_at: '2026-12-10T10:00:00Z', area: null, address: null },
  other_party: { id: 'worker-id', first_name: 'Lebo' },
};

afterEach(() => {
  platform.OS = 'ios';
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function render(element: ReactNode, verify: (container: HTMLDivElement) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(element));
    await verify(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
}

function button(container: HTMLElement, label: string) {
  const result = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  expect(result).toBeDefined();
  return result!;
}

test('S-11 opens checkout once and goes to payment status after the browser closes', async () => {
  vi.mocked(getBooking).mockResolvedValue(booking);
  vi.mocked(resumeCheckout).mockResolvedValue({ checkout_url: 'https://payments.example.test/session' });
  const browser = Promise.withResolvers<Awaited<ReturnType<typeof openBrowserAsync>>>();
  vi.mocked(openBrowserAsync).mockReturnValue(browser.promise);
  await render(<BookingDetailPage />, async (container) => {
    const primary = button(container, 'Continue to payment');
    await act(async () => {
      primary.click();
      primary.click();
    });
    expect(primary.disabled).toBe(true);
    expect(resumeCheckout).toHaveBeenCalledExactlyOnceWith(expect.anything(), booking.id);
    expect(openBrowserAsync).toHaveBeenCalledExactlyOnceWith('https://payments.example.test/session');
    expect(push).not.toHaveBeenCalled();
    await act(async () => browser.resolve({ type: 'dismiss' } as Awaited<ReturnType<typeof openBrowserAsync>>));
    expect(push).toHaveBeenCalledExactlyOnceWith({
      pathname: '/bookings/[id]/payment', params: { id: booking.id },
    });
  });
});

test('S-11 shows a localized checkout error without opening the browser', async () => {
  vi.mocked(getBooking).mockResolvedValue(booking);
  vi.mocked(resumeCheckout).mockRejectedValue(new ApiError(502, 'payment_provider_unavailable', 'Provider error'));
  await render(<BookingDetailPage />, async (container) => {
    await act(async () => button(container, 'Continue to payment').click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(en.errors.payment_provider_unavailable);
    expect(button(container, 'Continue to payment').disabled).toBe(false);
    expect(openBrowserAsync).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

test('My bookings lets a client-only account open historical worker bookings', async () => {
  vi.mocked(getMe).mockResolvedValue({ types: ['client'] } as MeResponse);
  vi.mocked(listBookings).mockResolvedValue([
    { ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined },
  ]);
  await render(<MyBookingsPage />, async (container) => {
    expect(button(container, 'Client').getAttribute('aria-pressed')).toBe('true');
    await act(async () => button(container, 'Worker').click());
    expect(container.textContent).toContain('Set up chairs');
  });
});

test('Android S-11 waits for the app to regain focus after opening checkout', async () => {
  platform.OS = 'android';
  vi.mocked(getBooking).mockResolvedValue(booking);
  vi.mocked(resumeCheckout).mockResolvedValue({ checkout_url: 'https://payments.example.test/session' });
  vi.mocked(openBrowserAsync).mockResolvedValue({ type: 'opened' } as Awaited<ReturnType<typeof openBrowserAsync>>);
  let appStateChange!: (state: string) => void;
  const remove = vi.fn();
  appState.addEventListener.mockImplementation((_type, listener) => {
    appStateChange = listener;
    return { remove };
  });
  await render(<BookingDetailPage />, async (container) => {
    const primary = button(container, 'Continue to payment');
    await act(async () => primary.click());
    expect(primary.disabled).toBe(true);
    expect(push).not.toHaveBeenCalled();
    await act(async () => appStateChange('background'));
    expect(push).not.toHaveBeenCalled();
    await act(async () => appStateChange('active'));
    expect(push).toHaveBeenCalledExactlyOnceWith({
      pathname: '/bookings/[id]/payment', params: { id: booking.id },
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

test('W-08 shows offline feedback, then returns to S-11 after confirmation', async () => {
  const funded = {
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, starts_at: '2020-12-10T10:00:00Z' },
  } as const;
  vi.mocked(getBooking).mockResolvedValue(funded);
  vi.mocked(markDone)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValue({ ...funded, status: 'marked_done', auto_release_at: new Date(Date.now() + 48 * 3600000).toISOString() });
  await render(<BookingDetailPage />, async (container) => {
    await act(async () => button(container, 'Mark job done').click());
    await act(async () => button(container, 'Confirm').click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You look offline');
    await act(async () => button(container, 'Confirm').click());
    expect(container.textContent).toContain('Marked done');
    expect(container.textContent).toContain('Payment releases on');
    expect(container.textContent).toContain('Releases automatically in');
  });
});

test('C-09 retries an offline confirmation with the same key and shows completion', async () => {
  const ready = { ...booking, status: 'marked_done', auto_release_at: new Date(Date.now() + 3600000).toISOString() } as const;
  vi.mocked(getBooking).mockResolvedValue(ready);
  vi.mocked(confirmBooking)
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce({ ...ready, status: 'completed' });
  await render(<BookingDetailPage />, async (container) => {
    expect(container.textContent).toContain('Releases automatically in');
    await tapConfirm(container, 'Confirm');
    expect(container.textContent).toContain('to Lebo?');
    await tapConfirm(container, 'Release payment');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/connection/i);
    await tapConfirm(container, 'Release payment');
    expect(container.textContent).toContain('Completed');
    expect(vi.mocked(confirmBooking).mock.calls[0]?.[2]).toBeTruthy();
    expect(vi.mocked(confirmBooking).mock.calls[1]?.[2]).toBe(vi.mocked(confirmBooking).mock.calls[0]?.[2]);
  });
});

async function tapConfirm(container: HTMLElement, label: string) {
  await act(async () => button(container, label).click());
}

test('S-11 counts down to expiry and hides checkout at the deadline', async () => {
  vi.useFakeTimers();
  vi.mocked(getBooking).mockResolvedValue({
    ...booking, expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  try {
    await render(<BookingDetailPage />, async (container) => {
      expect(container.textContent).toContain('Pay within 1 min');
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(container.textContent).toContain('Payment window ended. You can hire again from the applicant list.');
      expect(container.textContent).toContain('Cancelled');
      expect(container.textContent).not.toContain(en.bookings.continuePayment);
    });
  } finally {
    vi.useRealTimers();
  }
});
