// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import type { JobDetail, JobApplicant } from '@jeeker/shared';
import { within } from '@testing-library/dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import Applicants, { ApplicantsView } from './Applicants';
import { SessionProvider } from './session';
import { clearToken, writeToken } from './token-storage';
import { JobDetailView } from './MyJobs';

const applicant: JobApplicant = {
  application_id: 'application',
  status: 'pending',
  shortlisted: false,
  note: 'I can help.',
  applied_at: '2026-12-09T09:00:00.000Z',
  worker: { id: 'worker', first_name: 'Lebo', id_verified: true, photo_url: null },
  offering: { rate_cents: 20000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.5 },
  reason: { source: 'rules', code: 'experienced', params: { count: 3 } },
};

test('shows the reason on each card: rules text, AI text under a Suggested label', () => {
  const html = render([
    applicant,
    { ...applicant, application_id: 'ai', reason: { source: 'ai', text: 'Steady <b>worker</b>' } },
    { ...applicant, application_id: 'new', reason: { source: 'rules', code: 'new_worker', params: {} } },
  ]);
  expect(html).toContain('Has finished 3 jobs');
  expect(html).toContain('Suggested: Steady &lt;b&gt;worker&lt;/b&gt;');
  expect(html).toContain('New to Jeeker, no jobs yet');
});

const render = (result: Parameters<typeof ApplicantsView>[0]['result']) =>
  renderToStaticMarkup(<ApplicantsView id="job" result={result} onRetry={() => {}} />);

test('renders compact cards with only the available details', () => {
  const html = render([
    applicant,
    {
      ...applicant,
      application_id: 'other',
      status: 'hired',
      note: null,
      worker: { id: 'other-worker', first_name: null, id_verified: false, photo_url: null },
      offering: { ...applicant.offering, rate_cents: null, rating_avg: null },
    },
    { ...applicant, application_id: 'third', status: 'rejected' },
  ]);
  for (const label of [
    'Lebo',
    'ID verified',
    'Jobs completed: 3',
    'Rating: 4.5',
    'I can help.',
    'Pending',
    'Applicant',
    'No ratings yet',
    'Hired',
    'Rejected',
  ])
    expect(html).toContain(label);
  expect(html).toMatch(/R200(?![.,]?\d)/);
  expect(html.match(/<li[ >]/g)).toHaveLength(3);
  const [, fallback] = html.split(/<li[ >]/).slice(1);
  expect(fallback).not.toMatch(/ID verified|Rate:|I can help/);
  expect(html).toMatch(/<span[^>]*aria-hidden="true"[^>]*>L<\/span>/);
  expect(fallback).toMatch(/<span[^>]*aria-hidden="true"[^>]*>A<\/span>/);
});

test('shows the named photo and falls back to a decorative initial if it fails', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const photoUrl = 'https://fake-storage.invalid/applicant';
  try {
    await act(async () =>
      root.render(
        <ApplicantsView
          id="job"
          result={[{ ...applicant, worker: { ...applicant.worker, photo_url: photoUrl } }]}
        />,
      ),
    );
    const image = container.querySelector('img')!;
    expect(image.getAttribute('src')).toBe(photoUrl);
    expect(image.alt).toBe('Photo of Lebo');

    await act(async () => image.dispatchEvent(new Event('error')));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('span[aria-hidden="true"]')?.textContent).toBe('L');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('shows loading and empty states', () => {
  expect(render(undefined)).toContain('Loading applicants');
  expect(render([])).toContain('No applicants yet');
});

test.each([
  ['unknown', 'Something went wrong'],
  ['network_error', 'Check your connection'],
])('shows a retry for %s', (code, message) => {
  const html = render(code);
  expect(html).toContain(message);
  expect(html).toContain('Try again');
});

test('tells a non-client that applicants are for clients only', () => {
  const html = render('permission_denied');
  expect(html).toContain('Only clients can review applicants');
  expect(html).not.toContain('Try again');
});

test('FR-02 shows Not allowed yet with a link to S-06 when the ID is not verified', () => {
  const html = render('id_not_verified');
  expect(html).toContain('Not allowed yet');
  expect(html).toContain('Verify your ID to do this');
  expect(html).toContain('href="/verify-id"');
  expect(html).not.toContain('Try again');
});

test('job detail links to the applicants list even when empty', () => {
  const job: JobDetail = {
    id: 'job',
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
  const html = renderToStaticMarkup(
    <JobDetailView job={job} onEdit={() => {}} onCancel={() => {}} />,
  );
  expect(html).toMatch(/<a[^>]+href="\/jobs\/job\/applicants"[^>]*>Applicants: 0<\/a>/);
});

test('links to confirm hire for pending applicants only', () => {
  const html = render([
    applicant,
    { ...applicant, application_id: 'hired', status: 'hired' },
    { ...applicant, application_id: 'rejected', status: 'rejected' },
  ]);
  expect(html.match(/href="[^"]+\/hire"/g)).toEqual([
    'href="/jobs/job/applicants/application/hire"',
  ]);
  expect(html).toMatch(/>Hire<\/a>/);
});

test('shortlist count and toggle include only pending applicants', () => {
  const html = renderToStaticMarkup(
    <ApplicantsView
      id="job"
      result={[
        { ...applicant, shortlisted: true },
        { ...applicant, application_id: 'new', shortlisted: false },
        { ...applicant, application_id: 'hired', status: 'hired', shortlisted: true },
      ]}
      onShortlist={() => {}}
    />,
  );
  expect(html).toMatch(/href="\/jobs\/job\/shortlist"[^>]*>Shortlist \(1\)<\/a>/);
  expect(html.match(/>On shortlist ✓ Remove<\/button>/g)).toHaveLength(1);
  expect(html.match(/>Shortlist<\/button>/g)).toHaveLength(1);
});

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useParams: () => ({ id: 'job' }),
  useRouter: () => ({ push: vi.fn() }),
}));

test.each(['undo', 'expiry', 'layout', 'leave', 'second rejection', '409', 'offline', 'shortlist', 'shortlist button', 'reject button'] as const)(
  'reviews ranked cards through C-04: %s',
  async (action) => {
    const posts: { path: string; key: string | null; body: unknown }[] = [];
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        return Response.json({ applicants: [
          applicant,
          { ...applicant, application_id: 'second', worker: { ...applicant.worker, first_name: 'Sam' } },
        ] });
      }
      const path = new URL(url).pathname;
      posts.push({ path, key: new Headers(init.headers).get('Idempotency-Key'), body: JSON.parse(String(init.body)) });
      if (action === '409') return Response.json({ error: { code: 'application_not_pending' } }, { status: 409 });
      if (action === 'offline') throw new TypeError('Network error');
      return Response.json({ application: { id: applicant.application_id, shortlisted: true, status: 'rejected' } });
    });
    writeToken('fixture-client');
    const container = document.createElement('div');
    const root = createRoot(container);
    let mounted = true;
    const click = (label: string) => act(async () => {
      within(container).getByRole('button', { name: label }).click();
    });
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const key = (value: string, options: KeyboardEventInit = {}) => act(async () => {
      container.querySelector('[aria-keyshortcuts]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: value, bubbles: true, ...options }),
      );
    });
    try {
      await act(async () => root.render(<SessionProvider><Applicants /></SessionProvider>));
      await click('Cards');
      expect(container.querySelector('h2')?.textContent).toBe('Lebo');
      expect(container.textContent).not.toContain('Sam');
      expect(container.textContent).not.toContain('Hire');

      if (action === 'shortlist' || action === 'shortlist button') {
        if (action === 'shortlist button') await click(en.shortlist.add);
        else await key('ArrowRight');
        expect(posts).toEqual([{
          path: '/v1/applications/application/shortlist', key: expect.any(String), body: { shortlisted: true },
        }]);
        expect(container.querySelector('h2')?.textContent).toBe('Sam');
        return;
      }

      if (action === 'reject button') await click(en.applicants.reject);
      else await key('ArrowLeft');
      expect(container.querySelector('h2')?.textContent).toBe('Sam');
      expect(container.querySelector('[aria-live="polite"]')?.textContent).toContain('Rejected Lebo');
      expect(container.textContent).toContain('5 seconds');
      await tick(1000);
      expect(container.textContent).toContain('4 seconds');
      expect(posts).toEqual([]);

      if (action === 'undo') await key('z', { ctrlKey: true });
      if (action === 'layout') {
        await click('List');
        expect(posts).toHaveLength(1);
      }
      if (action === 'second rejection') {
        await click('Reject');
        expect(posts).toHaveLength(1);
        expect(container.textContent).toContain('No more applicants to review');
        await click('Undo');
        expect(container.querySelector('h2')?.textContent).toBe('Sam');
      }
      if (action === 'leave') {
        await act(async () => root.unmount());
        mounted = false;
        expect(posts).toHaveLength(1);
      }
      if (action === 'expiry') {
        await tick(3999);
        expect(posts).toEqual([]);
        await tick(1);
        expect(posts).toHaveLength(1);
      }
      await tick(6000);

      if (action === 'undo') {
        expect(posts).toEqual([]);
        expect(container.querySelector('h2')?.textContent).toBe('Lebo');
      } else {
        expect(posts).toEqual([{ path: '/v1/applications/application/reject', key: expect.any(String), body: {} }]);
      }
      if (action === '409' || action === 'offline') {
        expect(container.querySelector('h2')?.textContent).toBe('Lebo');
        expect(container.textContent).toContain(action === '409' ? 'no longer pending' : 'Check your connection');
      }
    } finally {
      if (mounted) await act(async () => root.unmount());
      clearToken();
      localStorage.clear();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);
