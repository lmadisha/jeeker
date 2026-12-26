// @vitest-environment jsdom

import { ApiError, getBooking } from '@jeeker/api-client';
import { PAYMENT_WAIT, type Booking } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import PaymentWaiting from './PaymentWaiting';

vi.mock('@jeeker/api-client', { spy: true });
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'booking-id' }) }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

const booking: Booking = {
  id: 'booking-id',
  job_id: 'job-id',
  role: 'client',
  job: { title: 'Set up chairs', starts_at: '2026-12-10T10:00:00Z', area: null, address: null },
  other_party: { id: 'worker-id', first_name: 'Lebo' },
  status: 'awaiting_payment',
  price_cents: 10000,
  fee_cents: 1500,
  total_cents: 11500,
  currency: 'ZAR',
  expires_at: null,
  funded_at: null,
  contact: null,
  marked_done_at: null,
  auto_release_at: null,
  proof_photos: [],
  dispute: null,
  review: { mine: null, theirs: null, window_ends_at: null },
};

const load = vi.mocked(getBooking);
const waiting = 'Waiting for the payment provider to confirm your payment';
const confirmed = 'Payment confirmed';

async function render(verify: (container: HTMLDivElement) => Promise<void>) {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PaymentWaiting />));
    await verify(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    load.mockReset();
  }
}

async function advance(ms: number = PAYMENT_WAIT.pollMs) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
}

test('FR-14 polls while awaiting and only confirms after the API returns funded', async () => {
  load.mockResolvedValue(booking);
  await render(async (container) => {
    expect(container.textContent).toContain(waiting);
    expect(container.querySelector('a[href="/bookings/booking-id"]')?.textContent).toBe('View booking');
    await advance();
    expect(container.textContent).toContain(waiting);
    expect(container.textContent).not.toContain(confirmed);

    load.mockResolvedValue({ ...booking, status: 'funded', funded_at: '2026-12-09T10:00:00.000Z' });
    await advance();
    expect(container.textContent).toContain(confirmed);
    expect(container.querySelector('a[href="/bookings/booking-id"]')?.textContent).toBe('View booking');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/jobs/job-id');
    await advance();
    expect(load).toHaveBeenCalledTimes(3);
  });
});

test('FR-14 shows a closed payment window and stops polling', async () => {
  load.mockResolvedValue({ ...booking, status: 'cancelled', expires_at: new Date(0).toISOString() });
  await render(async (container) => {
    expect(container.textContent).toContain('Payment window ended. You can hire again from the applicant list while the job is open.');
    expect(container.textContent).not.toContain(confirmed);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/jobs/job-id');
    await advance();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

test('FR-14 stops after five minutes and Check again restarts polling', async () => {
  load.mockResolvedValue(booking);
  await render(async (container) => {
    await advance(PAYMENT_WAIT.timeoutMs);
    expect(container.textContent).toContain('Still waiting for confirmation');
    expect(container.querySelector('a[href="/bookings/booking-id"]')?.textContent).toBe('View booking');
    const calls = load.mock.calls.length;
    await advance();
    expect(load).toHaveBeenCalledTimes(calls);
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe('Check again');
    await act(async () => button.click());
    expect(container.textContent).toContain(waiting);
    expect(load).toHaveBeenCalledTimes(calls + 1);
  });
});

test('FR-14 keeps the last status while offline and retries automatically', async () => {
  load.mockResolvedValue(booking);
  await render(async (container) => {
    load.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'));
    await advance();
    expect(container.textContent).toContain(waiting);
    expect(container.textContent).toContain('You’re offline');
    await advance();
    expect(container.textContent).not.toContain('You’re offline');
    expect(load).toHaveBeenCalledTimes(3);
  });
});

test('FR-14 shows the API error and offers a retry', async () => {
  load.mockRejectedValueOnce(
    new ApiError(503, 'bookings_unavailable', 'Bookings are unavailable.'),
  );
  load.mockResolvedValue(booking);
  await render(async (container) => {
    expect(container.textContent).toContain('Bookings are unavailable.');
    await act(async () => container.querySelector('button')!.click());
    expect(container.textContent).toContain(waiting);
  });
});

test('C-07 counts down from the last booking snapshot even while offline', async () => {
  load.mockResolvedValue({ ...booking, expires_at: new Date(Date.now() + 60_000).toISOString() });
  await render(async (container) => {
    expect(container.textContent).toContain('Pay within 1 min');
    load.mockRejectedValue(new ApiError(0, 'network_error', 'Offline'));
    await advance(60_000);
    expect(container.textContent).toContain('Payment window ended. You can hire again from the applicant list while the job is open.');
    expect(container.textContent).toContain('Cancelled');
  });
});

test('C-07 refreshes at the local deadline instead of trusting a stale unpaid snapshot', async () => {
  vi.useFakeTimers();
  const deadline = new Date(Date.now() + PAYMENT_WAIT.timeoutMs + 60_000).toISOString();
  load.mockResolvedValue({ ...booking, expires_at: deadline });
  await render(async (container) => {
    await advance(PAYMENT_WAIT.timeoutMs);
    expect(container.textContent).toContain('Still waiting for confirmation');
    load.mockResolvedValue({ ...booking, status: 'funded', expires_at: deadline, funded_at: new Date().toISOString() });
    await advance(60_000);
    expect(container.textContent).toContain(confirmed);
    expect(container.textContent).not.toContain('Cancelled');
  });
});
