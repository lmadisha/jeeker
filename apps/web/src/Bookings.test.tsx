// @vitest-environment jsdom

import { ApiError, confirmBooking, getBooking, getMe, listBookings, markDone, raiseDispute, resumeCheckout, submitBookingReview, uploadDisputePhoto, uploadProofPhoto } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { Booking, MeResponse } from '@jeeker/shared';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { BookingDetailPage, BookingReviewPage, MyBookingsPage } from './Bookings';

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
    raiseDispute: vi.fn(),
    uploadDisputePhoto: vi.fn(),
    uploadProofPhoto: vi.fn(),
    submitBookingReview: vi.fn(),
  };
});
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
  contact: null,
  marked_done_at: null,
  auto_release_at: null,
  proof_photos: [],
  dispute: null,
  review: { mine: null, theirs: null, window_ends_at: null },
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

test('S-11 shows client amounts and opens resumed checkout after one request for two clicks', async () => {
  vi.mocked(getBooking).mockResolvedValue(booking);
  const assign = vi.fn();
  vi.stubGlobal('window', new Proxy(window, {
    get: (target, key) => key === 'location' ? { assign } : Reflect.get(target, key, target),
  }));
  let finish!: (result: { checkout_url: string }) => void;
  vi.mocked(resumeCheckout).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  await render(<BookingDetailPage />, async (container) => {
    expect(container.textContent).toContain('Set up chairs');
    expect(container.textContent).toContain('Cape Town');
    expect(container.textContent).toContain('Worker: Lebo');
    expect(container.textContent).toContain('Address: Shown once payment is confirmed');
    expect(container.textContent).toContain('Contact details appear once the booking is paid.');
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(container.textContent).toContain('115.00');
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Continue to payment')!;
    await act(async () => {
      button.click();
      button.click();
    });
    expect(button.disabled).toBe(true);
    expect(resumeCheckout).toHaveBeenCalledExactlyOnceWith(expect.anything(), booking.id);
    expect(assign).not.toHaveBeenCalled();
    await act(async () => finish({ checkout_url: 'https://payments.example.test/session' }));
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://payments.example.test/session');
  });
});

test('S-11 shows a funded worker the address and job price', async () => {
  vi.mocked(getBooking).mockResolvedValue({
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, address: '12 Test Street' },
    contact: { first_name: 'Lebo', phone: '+12025550101' },
  });
  await render(<BookingDetailPage />, (container) => {
    expect(container.textContent).toContain('Address: 12 Test Street');
    expect(container.textContent).toContain('Client: Lebo');
    expect(container.textContent).toContain('Contact: Lebo');
    expect(container.querySelector('a[href="tel:+12025550101"]')?.textContent).toBe('+12025550101');
    expect(container.textContent).toContain('100.00');
    expect(container.textContent).not.toMatch(/115\.00|15\.00/);
    expect(container.textContent).not.toContain('Continue to payment');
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

test('S-11 shows a localized checkout error and allows another attempt', async () => {
  vi.mocked(getBooking).mockResolvedValue(booking);
  vi.mocked(resumeCheckout).mockRejectedValue(new ApiError(502, 'payment_provider_unavailable', 'Provider error'));
  await render(<BookingDetailPage />, async (container) => {
    await choose(container, 'Continue to payment');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(en.errors.payment_provider_unavailable);
    expect(container.querySelector('button')?.disabled).toBe(false);
  });
});

test('My bookings lets a client-only account open historical worker bookings', async () => {
  vi.mocked(getMe).mockResolvedValue({ types: ['client'] } as MeResponse);
  vi.mocked(listBookings).mockResolvedValue([
    { ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined },
  ]);
  await render(<MyBookingsPage />, async (container) => {
    expect(container.querySelector('button[aria-pressed=true]')?.textContent).toBe('Client');
    await choose(container, 'Worker');
    expect(container.querySelector('a[href="/bookings/booking-id"]')?.textContent).toContain('Set up chairs');
  });
});

test('W-08 confirms with no photos and keeps the same key after an offline retry', async () => {
  const funded = {
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, starts_at: '2020-12-10T10:00:00Z' },
  } as const;
  vi.mocked(getBooking).mockResolvedValue(funded);
  vi.mocked(markDone)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValue({ ...funded, status: 'marked_done', auto_release_at: new Date(Date.now() + 48 * 3600000).toISOString() });
  await render(<BookingDetailPage />, async (container) => {
    await choose(container, 'Mark job done');
    expect(container.textContent).toContain('The client has 48 hours to confirm or raise a problem');
    expect(container.querySelector('input[type=file]')?.getAttribute('capture')).toBe('environment');
    await choose(container, 'Confirm');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You look offline');
    await choose(container, 'Confirm');
    expect(vi.mocked(markDone).mock.calls[0]?.[2]).toBeTruthy();
    expect(vi.mocked(markDone).mock.calls[1]?.[2]).toBe(vi.mocked(markDone).mock.calls[0]?.[2]);
    expect(container.textContent).toContain('Marked done');
    expect(container.textContent).toContain('Payment releases on');
    expect(container.textContent).toContain('Releases automatically in');
  });
});

test('S-11 holds the worker action until the job starts', async () => {
  vi.mocked(getBooking).mockResolvedValue({
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, starts_at: '2099-12-10T10:00:00Z' },
  });
  await render(<BookingDetailPage />, (container) => {
    expect(container.textContent).toContain('You can mark this done once the job starts on');
    expect(container.textContent).not.toContain('Mark job done');
  });
});

test('W-08 shows an uploaded photo and S-11 shows it after confirmation', async () => {
  const funded = {
    ...booking, role: 'worker', status: 'funded', fee_cents: undefined, total_cents: undefined,
    job: { ...booking.job, starts_at: '2020-12-10T10:00:00Z' },
  } as const;
  const photo = { id: 'proof', url: 'https://example.test/proof.png' };
  vi.mocked(getBooking).mockResolvedValue(funded);
  vi.mocked(uploadProofPhoto).mockResolvedValue(photo);
  vi.mocked(markDone).mockResolvedValue({
    ...funded, status: 'marked_done', auto_release_at: '2020-12-12T12:00:00Z', proof_photos: [photo],
  });
  await render(<BookingDetailPage />, async (container) => {
    await choose(container, 'Mark job done');
    const input = container.querySelector('input[type=file]')!;
    const file = new File(['fixture'], 'proof.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(uploadProofPhoto).toHaveBeenCalledExactlyOnceWith(
      expect.anything(), funded.id, file, 'image/png', expect.any(String),
    );
    expect(container.querySelector('img[alt="Proof photo 1"]')).toBeTruthy();
    await choose(container, 'Confirm');
    expect(container.textContent).toContain('Marked done');
    expect(container.querySelector('img[alt="Proof photo 1"]')).toBeTruthy();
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
    await choose(container, 'Confirm');
    expect(container.textContent).toContain('to Lebo?');
    await choose(container, 'Release payment');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/connection/i);
    await choose(container, 'Release payment');
    expect(container.textContent).toContain('Completed');
    expect(vi.mocked(confirmBooking).mock.calls[0]?.[2]).toBeTruthy();
    expect(vi.mocked(confirmBooking).mock.calls[1]?.[2]).toBe(vi.mocked(confirmBooking).mock.calls[0]?.[2]);
  });
});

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

test('S-11 refreshes at the local deadline instead of showing a paid booking as cancelled', async () => {
  vi.useFakeTimers();
  const expires_at = new Date(Date.now() + 60_000).toISOString();
  vi.mocked(getBooking).mockResolvedValue({ ...booking, expires_at });
  try {
    await render(<BookingDetailPage />, async (container) => {
      expect(container.textContent).toContain('Pay within 1 min');
      vi.mocked(getBooking).mockResolvedValue({ ...booking, expires_at, status: 'funded', funded_at: new Date().toISOString() });
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(container.textContent).not.toContain('Cancelled');
      expect(container.textContent).not.toContain('Payment window ended');
    });
  } finally {
    vi.useRealTimers();
  }
});

test('S-11 and C-09 offer a dispute to either party before release', async () => {
  for (const candidate of [
    { ...booking, status: 'marked_done' } as const,
    { ...booking, role: 'worker', fee_cents: undefined, total_cents: undefined, status: 'funded' } as const,
  ]) {
    vi.mocked(getBooking).mockResolvedValue(candidate);
    await render(<BookingDetailPage />, (container) => {
      const action = [...container.querySelectorAll('a')].find((link) => link.textContent === 'Raise a dispute');
      expect(action?.getAttribute('href')).toBe('/bookings/booking-id/dispute');
    });
  }
});

test('a disputed booking shows the decision window instead of the action', async () => {
  vi.mocked(getBooking).mockResolvedValue({ ...booking, status: 'disputed' });
  await render(<BookingDetailPage />, (container) => {
    expect(container.textContent).toContain('Dispute open. Jeeker will decide within 5 working days.');
    expect(container.textContent).not.toContain('Raise a dispute');
  });
});

test('S-13 confirms the freeze and keeps the same dispute and photo on offline retry', async () => {
  vi.mocked(getBooking).mockResolvedValue({ ...booking, status: 'funded' });
  vi.mocked(uploadDisputePhoto).mockResolvedValue({ key: 'private-key' });
  const reason = 'The delivered work differs from what we agreed.';
  vi.mocked(raiseDispute)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'offline'))
    .mockResolvedValueOnce({
      id: 'dispute-id', booking_id: booking.id, created_at: '2026-12-12T10:00:00Z',
      raised_by: 'client-id', reason, photos: ['private-key'], status: 'open',
    });
  const { default: RaiseDisputePage } = await import('./RaiseDispute');
  await render(<RaiseDisputePage />, async (container) => {
    const input = container.querySelector('textarea')!;
    expect(input).toBeTruthy();
    expect(container.textContent).toContain('0 / 1000');
    const file = new File(['fixture'], 'evidence.png', { type: 'image/png' });
    const photos = container.querySelector<HTMLInputElement>('input[type=file]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, reason);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      Object.defineProperty(photos, 'files', { value: [file], configurable: true });
      photos.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain(`${reason.length} / 1000`);
    await choose(container, 'Review dispute');
    expect(container.textContent).toContain('The payout will be frozen until Jeeker decides.');
    expect(raiseDispute).not.toHaveBeenCalled();
    await choose(container, 'Submit dispute');
    expect(container.querySelector('[role=alert]')?.textContent).toContain(en.errors.network_error);
    await choose(container, 'Submit dispute');
    expect(uploadDisputePhoto).toHaveBeenCalledTimes(1);
    expect(raiseDispute).toHaveBeenCalledTimes(2);
    expect(vi.mocked(raiseDispute).mock.calls[0]?.slice(1)).toEqual([
      booking.id, { reason, photos: ['private-key'] }, expect.any(String),
    ]);
    expect(vi.mocked(raiseDispute).mock.calls[1]?.[3]).toBe(vi.mocked(raiseDispute).mock.calls[0]?.[3]);
    expect(container.textContent).toContain('Dispute open. Jeeker will decide within 5 working days.');
  });
});

const reviewable: Booking = {
  ...booking, status: 'completed',
  review: { mine: null, theirs: null, window_ends_at: '2099-01-01T12:00:00Z' },
};

test('S-11 links to S-14 only while an unsubmitted review can be sent', async () => {
  vi.mocked(getBooking).mockResolvedValue(reviewable);
  await render(<BookingDetailPage />, (container) => {
    expect(container.querySelector('a[href="/bookings/booking-id/review"]')?.textContent).toBe('Leave a review');
  });
  vi.mocked(getBooking).mockResolvedValue({ ...reviewable, review: { ...reviewable.review!, window_ends_at: '2000-01-01T00:00:00Z' } });
  await render(<BookingDetailPage />, (container) => {
    expect(container.querySelector('a[href$="/review"]')).toBeNull();
    expect(container.textContent).toContain('The review window has closed.');
  });
  const received = { id: 'theirs', stars: 4, comment: 'Clear instructions', visible: true, created_at: '2000-01-01T00:00:00Z' };
  vi.mocked(getBooking).mockResolvedValue({
    ...reviewable, review: { mine: null, theirs: received, window_ends_at: '2000-01-01T00:00:00Z' },
  });
  await render(<BookingDetailPage />, (container) => {
    expect(container.querySelector('a[href="/bookings/booking-id/review"]')?.textContent).toBe('View reviews');
  });
});

test('S-14 picks a rating and retries offline without losing the selection or key', async () => {
  vi.mocked(getBooking).mockResolvedValue(reviewable);
  vi.mocked(submitBookingReview)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'Offline'))
    .mockResolvedValue({ id: 'review', stars: 5, comment: null, visible: false, created_at: '2098-12-31T12:00:00Z' });
  await render(<BookingReviewPage />, async (container) => {
    const group = container.querySelector('[role="radiogroup"]')!;
    expect(group.querySelectorAll('input[type="radio"]')).toHaveLength(5);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await act(async () => group.querySelector<HTMLInputElement>('input[value="5"]')!.click());
    await choose(container, 'Submit review');
    expect(container.textContent).toContain(en.errors.network_error);
    await choose(container, 'Submit review');
    expect(vi.mocked(submitBookingReview).mock.calls[0]?.slice(1)).toEqual(vi.mocked(submitBookingReview).mock.calls[1]?.slice(1));
    expect(container.textContent).toContain('Thanks. Your review appears when Lebo reviews you');
    expect(container.querySelector('form')).toBeNull();
  });
});

test('S-14 displays the two published reviews', async () => {
  const mine = { id: 'mine', stars: 5, comment: 'Good work', visible: true, created_at: '2098-12-31T12:00:00Z' };
  vi.mocked(getBooking).mockResolvedValue({
    ...reviewable, review: { ...reviewable.review!, mine, theirs: { ...mine, id: 'theirs', stars: 4, comment: 'Clear instructions' } },
  });
  await render(<BookingReviewPage />, (container) => {
    expect(container.textContent).toContain('Good work');
    expect(container.textContent).toContain('Clear instructions');
    expect(container.querySelector('form')).toBeNull();
  });
});
