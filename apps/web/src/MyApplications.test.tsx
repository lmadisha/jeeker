// @vitest-environment jsdom

import { ApiError, listMyApplications, withdrawApplication } from '@jeeker/api-client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import MyApplications from './MyApplications';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  listMyApplications: vi.fn(),
  withdrawApplication: vi.fn(),
}));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

// The pending job's link depends on its start time, so pin the clock before it.
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-12-15T00:00:00Z'));

const pending = {
  id: 'pending', status: 'pending' as const, created_at: '2026-12-12T09:00:00Z', note: 'I can help',
  job: { id: 'job-id', title: 'Set up chairs', starts_at: '2026-12-20T10:00:00Z', area: 'Cape Town' },
};
const hired = {
  ...pending, id: 'hired', status: 'hired' as const, booking_id: 'booking-id', note: null,
  job: { ...pending.job, title: 'Serve lunch' },
};

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function render(verify: (container: HTMLDivElement) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<MyApplications />));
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

async function choose(container: HTMLElement, label: string) {
  await act(async () => button(container, label).click());
}

test('groups rows, opens the right destinations and moves a pending row only after confirmed withdrawal', async () => {
  vi.mocked(listMyApplications).mockResolvedValue([pending, hired]);
  vi.mocked(withdrawApplication).mockResolvedValue({
    id: pending.id, job_id: pending.job.id, created_at: pending.created_at, note: pending.note, status: 'withdrawn',
  });
  await render(async (container) => {
    const headings = () => [...container.querySelectorAll('h2')].map(({ textContent }) => textContent);
    expect(headings()).toEqual(['Pending', 'Hired']);
    expect(container.querySelector('a[href="/browse/job-id"]')?.textContent).toContain('Set up chairs');
    expect(container.querySelector('a[href="/bookings/booking-id"]')?.textContent).toContain('Serve lunch');
    await choose(container, 'Withdraw');
    await choose(container, 'Keep application');
    expect(withdrawApplication).not.toHaveBeenCalled();
    await choose(container, 'Withdraw');
    await choose(container, 'Confirm withdrawal');
    expect(withdrawApplication).toHaveBeenCalledExactlyOnceWith(expect.anything(), pending.id, expect.any(String));
    expect(headings()).toEqual(['Hired', 'Withdrawn']);
    // A withdrawn row has no public job page to open.
    expect(container.querySelector('a[href="/browse/job-id"]')).toBeNull();
    expect(container.textContent).toContain('Set up chairs');
  });
});

test('groups closed applications without a link or withdrawal', async () => {
  vi.mocked(listMyApplications).mockResolvedValue([{ ...pending, status: 'closed' }]);
  await render(async (container) => {
    const group = container.querySelector('section[aria-labelledby="applications-closed"]')!;
    expect(group.querySelector('h2')?.textContent).toBe('Job no longer available');
    expect(group.textContent).toContain('Set up chairs');
    expect(group.querySelector('a')).toBeNull();
    expect(group.textContent).not.toContain('Withdraw');
  });
});

test('shows loading, offline, error and empty states with a retry', async () => {
  let fail!: (error: ApiError) => void;
  vi.mocked(listMyApplications)
    .mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }))
    .mockRejectedValueOnce(new ApiError(503, 'internal_error', 'unavailable'))
    .mockResolvedValueOnce([]);
  await render(async (container) => {
    expect(container.textContent).toContain('Loading applications');
    await act(async () => fail(new ApiError(0, 'network_error', 'offline')));
    expect(container.textContent).toContain('Could not connect. Check your connection and try again.');
    await choose(container, 'Try again');
    expect(container.textContent).toContain('unavailable');
    await choose(container, 'Try again');
    expect(container.textContent).toContain('You haven’t applied to any jobs yet.');
  });
});

test('retains a pending row and retries with the same key after a connection failure', async () => {
  vi.mocked(listMyApplications).mockResolvedValue([pending]);
  vi.mocked(withdrawApplication)
    .mockRejectedValueOnce(new ApiError(0, 'network_error', 'offline'))
    .mockResolvedValueOnce({
      id: pending.id, job_id: pending.job.id, created_at: pending.created_at, note: pending.note, status: 'withdrawn',
    });
  await render(async (container) => {
    await choose(container, 'Withdraw');
    await choose(container, 'Confirm withdrawal');
    expect(container.textContent).toContain('You look offline');
    expect(container.querySelector('h2')?.textContent).toBe('Pending');
    await choose(container, 'Confirm withdrawal');
    const keys = vi.mocked(withdrawApplication).mock.calls.map(([, , key]) => key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(container.querySelector('h2')?.textContent).toBe('Withdrawn');
  });
});
