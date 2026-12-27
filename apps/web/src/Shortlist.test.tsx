// @vitest-environment jsdom

import type { JobApplicant } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import Applicants, { ApplicantsView } from './Applicants';
import { SessionProvider } from './session';
import Shortlist from './Shortlist';
import { clearToken, writeToken } from './token-storage';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useParams: () => ({ id: 'job' }),
  useRouter: () => ({ push: vi.fn() }),
}));

const applicant: JobApplicant = {
  application_id: 'application',
  status: 'pending',
  shortlisted: true,
  note: null,
  applied_at: '2026-12-09T09:00:00.000Z',
  worker: { id: 'worker', first_name: 'Lebo', id_verified: true, photo_url: null },
  offering: { rate_cents: 20000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.5 },
  reason: { source: 'rules', code: 'experienced', params: { count: 3 } },
};

test('shortlist shows only shortlisted pending applicants with Hire and Remove', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const onShortlist = vi.fn();
  try {
    await act(async () =>
      root.render(
        <ApplicantsView
          shortlist
          id="job"
          result={[
            applicant,
            { ...applicant, application_id: 'not-shortlisted', shortlisted: false },
            { ...applicant, application_id: 'hired', status: 'hired' },
          ]}
          onShortlist={onShortlist}
        />,
      ),
    );
    expect(container.querySelectorAll('li')).toHaveLength(1);
    expect(container.textContent).toContain('Lebo');
    expect(container.textContent).toMatch(/R200(?![.,]?\d)/);
    expect(container.textContent).toContain('Rating: 4.5');
    expect(container.querySelector('a[href="/jobs/job/applicants/application/hire"]')?.textContent).toBe('Hire');
    const remove = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Remove');
    expect(remove).toBeDefined();
    await act(async () => remove!.click());
    expect(onShortlist).toHaveBeenCalledWith('application', false);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('shortlist shows loading, offline, and an empty state with a link back', () => {
  const render = (result: JobApplicant[] | string | undefined) =>
    renderToStaticMarkup(<ApplicantsView shortlist id="job" result={result} onRetry={() => {}} />);
  expect(render(undefined)).toContain('Loading shortlist');
  expect(render('network_error')).toContain('Check your connection');
  expect(render('network_error')).toContain('Try again');
  expect(render([])).toContain('No shortlisted applicants yet');
  expect(render([])).toContain('href="/jobs/job/applicants"');
});

test.each([true, false])('shortlist navigation waits for the pending write (success: %s)', async (success) => {
  let finishWrite!: (response: Response) => void;
  const write = new Promise<Response>((resolve) => { finishWrite = resolve; });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return write;
    return Response.json({ applicants: [{ ...applicant, shortlisted: false }] });
  }));
  writeToken('fixture-client');
  const container = document.createElement('div');
  const root = createRoot(container);
  const href = '/jobs/job/shortlist';
  try {
    await act(async () => root.render(<SessionProvider><Applicants /></SessionProvider>));
    expect(container.querySelector(`a[href="${href}"]`)?.textContent).toBe('Shortlist (0)');
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === 'Shortlist');
    await act(async () => button!.click());

    const disabled = container.querySelector('[role="link"][aria-disabled="true"]');
    expect(disabled?.textContent).toBe('Shortlist (0)');
    expect(disabled?.hasAttribute('href')).toBe(false);
    expect(container.querySelector(`a[href="${href}"]`)).toBeNull();

    await act(async () => finishWrite(success
      ? Response.json({ application: { id: applicant.application_id, shortlisted: true } })
      : Response.json({ error: 'not_found' }, { status: 404 }),
    ));
    expect(container.querySelector(`a[href="${href}"]:not([aria-disabled="true"])`)?.textContent)
      .toBe(success ? 'Shortlist (1)' : 'Shortlist (0)');
  } finally {
    await act(async () => root.unmount());
    clearToken();
    vi.unstubAllGlobals();
  }
});

test('the screens save through the API client and load the shortlist on reopen', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let shortlisted = false;
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      expect(new URL(url).pathname).toBe('/v1/applications/application/shortlist');
      expect(new Headers(init.headers).has('Idempotency-Key')).toBe(true);
      const body = JSON.parse(String(init.body)) as { shortlisted: boolean };
      shortlisted = body.shortlisted;
      return Response.json({ application: { id: applicant.application_id, shortlisted } });
    }
    expect(new URL(url).pathname).toBe('/v1/jobs/job/applicants');
    return Response.json({ applicants: [{ ...applicant, shortlisted }] });
  });
  vi.stubGlobal('fetch', request);
  writeToken('fixture-client');
  const container = document.createElement('div');
  let root = createRoot(container);
  const render = (Page: typeof Applicants) =>
    act(async () => root.render(<SessionProvider><Page /></SessionProvider>));
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };

  try {
    await render(Applicants);
    await click('Shortlist');
    expect(container.textContent).toContain('Shortlist (1)');
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(Shortlist);
    expect(container.textContent).toContain('Lebo');
    await click('Remove');
    expect(container.textContent).toContain('No shortlisted applicants yet');
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(Shortlist);
    expect(container.textContent).toContain('No shortlisted applicants yet');
    expect(request).toHaveBeenCalledTimes(5);
  } finally {
    await act(async () => root.unmount());
    clearToken();
    vi.unstubAllGlobals();
  }
});
