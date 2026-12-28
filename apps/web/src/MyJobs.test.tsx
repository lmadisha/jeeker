// @vitest-environment jsdom

import { ApiError, getJob } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import type { JobDetail } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { JobDetailPage } from './MyJobs';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(),
  getJob: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'job-id' }),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));

const job: JobDetail = {
  id: 'job-id',
  category_id: 'event',
  category_name: 'Event setup',
  title: 'Set out tables',
  description: 'Twenty tables',
  starts_at: '2026-12-20T12:00:00Z',
  created_at: '2026-12-09T09:00:00Z',
  price_cents: 25000,
  currency: 'ZAR',
  workers_needed: 2,
  location: { lat: 0, lng: 0 },
  address: 'Hall',
  area: null,
  status: 'open',
  applicant_count: 0,
  has_booking: false,
};

test('job detail clears the error after retrying a failed read', async () => {
  const readError = new ApiError(503, 'jobs_unavailable', 'The job service is busy.');
  vi.mocked(getJob).mockRejectedValueOnce(readError).mockResolvedValueOnce(job);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<JobDetailPage />));
    expect(container.textContent).toContain(readError.message);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === en.screenState.retry);
    expect(retry).toBeDefined();

    await act(async () => retry!.click());

    expect(getJob).toHaveBeenCalledTimes(2);
    expect(container.querySelector('h1')?.textContent).toBe(job.title);
    expect(container.textContent).not.toContain(readError.message);
    expect(container.textContent).not.toContain(errorText('unknown'));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('a discarded edit reads the job again before the next one, because it may have changed elsewhere', async () => {
  let answer!: (saved: JobDetail) => void;
  vi.mocked(getJob).mockReset().mockResolvedValueOnce(job).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = (label: string) => act(async () => {
    [...container.querySelectorAll('button')].find((button) => button.textContent === label)!.click();
  });
  try {
    await act(async () => root.render(<JobDetailPage />));
    await click(en.myJobs.edit);
    await click(en.myJobs.discard);
    expect(container.textContent).not.toContain(en.myJobs.edit);
    await act(async () => answer({ ...job, title: 'Fold chairs' }));
    expect(getJob).toHaveBeenCalledTimes(2);
    await click(en.myJobs.edit);
    expect([...container.querySelectorAll('input')].map((input) => input.value)).toContain('Fold chairs');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
