// @vitest-environment jsdom

import { ApiError, getBooking, getMe, listBookings } from '@jeeker/api-client';
import type { Booking, MeResponse } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { BookingDetailPage, MyBookingsPage } from './Bookings';

vi.mock('@jeeker/api-client', { spy: true });
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'booking-id' }) }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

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
  job: { title: 'Set up chairs', starts_at: '2026-12-10T10:00:00Z', area: 'Cape Town', address: null },
  other_party: { id: 'worker-id', first_name: 'Lebo' },
};

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function render(element: ReactNode, verify: (container: HTMLDivElement) => void | Promise<void>) {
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

async function choose(container: HTMLElement, label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

test('S-11 offers the client the existing payment route and shows all amounts', async () => {
  vi.mocked(getBooking).mockResolvedValue(booking);
  await render(<BookingDetailPage />, (container) => {
    expect(container.textContent).toContain('Set up chairs');
    expect(container.textContent).toContain('Cape Town');
    expect(container.textContent).toContain('Worker: Lebo');
    expect(container.textContent).toContain('Address: Shown once payment is confirmed');
    expect(container.textContent).toContain('115.00');
    expect(container.querySelector('a[href="/bookings/booking-id/payment"]')?.textContent).toBe('Continue to payment');
  });
});

test('S-11 shows a funded worker the address and job price', async () => {
  vi.mocked(getBooking).mockResolvedValue({
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, address: '12 Test Street' },
  });
  await render(<BookingDetailPage />, (container) => {
    expect(container.textContent).toContain('Address: 12 Test Street');
    expect(container.textContent).toContain('Client: Lebo');
    expect(container.textContent).toContain('100.00');
    expect(container.textContent).not.toMatch(/115\.00|15\.00/);
    expect(container.querySelector('a[href$="/payment"]')).toBeNull();
  });
});

test('S-11 shows offline feedback and retries the read', async () => {
  vi.mocked(getBooking)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValue(booking);
  await render(<BookingDetailPage />, async (container) => {
    expect(container.textContent).toContain('You look offline');
    expect(container.querySelector('a[href="/bookings"]')?.textContent).toBe('My bookings');
    await choose(container, 'Try again');
    expect(container.textContent).toContain('Set up chairs');
  });
});

test('My bookings keeps the status tabs on a single scrollable row', async () => {
  vi.mocked(getMe).mockResolvedValue({ types: ['worker'] } as MeResponse);
  vi.mocked(listBookings).mockResolvedValue([]);
  await render(<MyBookingsPage />, (container) => {
    const tablist = container.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(tablist.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(tablist.style.flexWrap).toBe('nowrap');
    expect(tablist.style.overflowX).toBe('auto');
  });
});

test('W-07 and C-08 switch roles, open booking detail, and show closed statuses in Completed', async () => {
  vi.mocked(getMe).mockResolvedValue({ types: ['worker', 'client'] } as MeResponse);
  vi.mocked(listBookings).mockResolvedValue([
    { ...booking, role: 'worker', fee_cents: undefined, total_cents: undefined },
    { ...booking, id: 'done-id', role: 'worker', fee_cents: undefined, total_cents: undefined, status: 'marked_done' },
    { ...booking, id: 'cancelled-id', status: 'cancelled' },
    { ...booking, id: 'refunded-id', status: 'refunded' },
  ]);
  await render(<MyBookingsPage />, async (container) => {
    await choose(container, 'Worker');
    expect(container.querySelector('a[href="/bookings/booking-id"]')).toBeNull();
    await choose(container, 'Awaiting confirmation');
    const row = container.querySelector('a[href="/bookings/done-id"]');
    expect(row?.textContent).toContain('100.00');
    expect(row?.textContent).toContain('Lebo');

    await choose(container, 'Client');
    expect(container.textContent).toContain('To confirm');
    await choose(container, 'Completed');
    expect(container.querySelector('a[href="/bookings/cancelled-id"]')?.textContent).toMatch(/Cancelled.*115\.00/);
    expect(container.querySelector('a[href="/bookings/refunded-id"]')?.textContent).toContain('Refunded');
    await choose(container, 'Disputed');
    expect(container.textContent).toContain('No disputed bookings');
  });
});
