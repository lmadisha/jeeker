// @vitest-environment jsdom

import type { JobDetail, JobApplicant } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { ApplicantsView } from './Applicants';
import { JobDetailView } from './MyJobs';

const applicant: JobApplicant = {
  application_id: 'application',
  status: 'pending',
  shortlisted: false,
  note: 'I can help.',
  applied_at: '2026-12-09T09:00:00.000Z',
  worker: { id: 'worker', first_name: 'Lebo', id_verified: true, photo_url: null },
  offering: { rate_cents: 20000, currency: 'ZAR', jobs_completed: 3, rating_avg: 4.5 },
};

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
    'R200.00',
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

test('tells the client to verify their ID when access is denied', () => {
  const html = render('permission_denied');
  expect(html).toContain('Verify your ID to continue');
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
