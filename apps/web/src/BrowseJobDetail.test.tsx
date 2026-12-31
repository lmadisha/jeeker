// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import { jobStartLabel } from '@jeeker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { BrowseJobDetailView } from './BrowseJobDetail';

const openJob = {
  id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables',
  description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', price_cents: 25000,
  currency: 'ZAR' as const, workers_needed: 2, urgent: true, distance_m: 2000, area: 'Gardens',
  client_rating: null, applied: false, my_offering: null, requirements: [],
};

test('renders the public area, rounded distance and rating placeholder', () => {
  const html = renderToStaticMarkup(<BrowseJobDetailView state={{ kind: 'ready', job: openJob }} />);
  for (const label of ['Gardens', '2 km', 'No reviews yet', jobStartLabel(openJob.starts_at)]) expect(html).toContain(label);
});

const page = (state: Parameters<typeof BrowseJobDetailView>[0]['state']) => {
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<BrowseJobDetailView state={state} />);
  return screen;
};

test('the price stands under the title, hidden beside a column, and again in the column', () => {
  const screen = page({ kind: 'ready', job: openJob });
  expect(screen.querySelector('h1')!.nextElementSibling!.textContent).toBe('R250');
  expect(screen.querySelector('h1')!.nextElementSibling!.classList).toContain('jk-no-column');
  const summary = screen.querySelector('.jk-action-summary')!;
  expect(summary.textContent).toBe(`R250${en.browseJobs.workerReceives}`);
  expect(screen.textContent!.split('R250')).toHaveLength(3);
});

test('Apply is the one main button, after the content, in the bar', () => {
  const screen = page({ kind: 'ready', job: openJob });
  expect(screen.querySelectorAll('.jk-btn-primary')).toHaveLength(1);
  const apply = screen.querySelector('a[href="/browse/job/apply"]')!;
  expect(apply.closest('.jk-action-button')).not.toBeNull();
  const back = screen.querySelector('a[href="/browse"]')!;
  expect(back.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('after applying there is no button, and the price stays', () => {
  const screen = page({ kind: 'ready', job: { ...openJob, applied: true } });
  expect(screen.querySelector('.jk-action-button')).toBeNull();
  expect(screen.querySelector('h1')!.nextElementSibling!.textContent).toBe('R250');
  expect(screen.querySelector('.jk-action-summary')!.textContent).toContain('R250');
});

test.each([
  [{ applications_closed: true }, false, en.errors.applications_closed],
  [{ applications_closed: true, applied: true }, false, en.errors.already_applied],
  [{}, true, undefined],
])('a closed job offers no Apply, and already applied comes first (%o)', (change, apply, message) => {
  const screen = page({ kind: 'ready', job: { ...openJob, ...change } });
  expect(screen.querySelector('a[href="/browse/job/apply"]') !== null).toBe(apply);
  for (const text of [en.errors.applications_closed, en.errors.already_applied]) {
    expect(screen.textContent!.includes(text)).toBe(text === message);
  }
});

test.each(['loading', 'locating', 'notFound', 'locationError'] as const)('no button and no column while %s', (kind) => {
  expect(page({ kind }).querySelector('.jk-action')).toBeNull();
});

test('offers a way back when the job is no longer open', () => {
  const html = renderToStaticMarkup(<BrowseJobDetailView onRetry={() => {}} state={{ kind: 'notFound' }} />);
  expect(html).toContain('This job is no longer open');
  expect(html).toContain('href="/browse"');
});

test.each([false, true])('shows the appropriate application action when applied is %s', (applied) => {
  const html = renderToStaticMarkup(<BrowseJobDetailView state={{ kind: 'ready', job: { ...openJob, applied } }} />);
  expect(html.includes('href="/browse/job/apply"')).toBe(!applied);
  expect(html.includes('Already applied')).toBe(applied);
});

test('lists the category requirements with the worker status and a link to certificates', () => {
  const requirements = [
    { id: 'a', name: 'Safety certificate', status: 'approved' as const },
    { id: 'b', name: 'First aid', status: 'pending' as const },
    { id: 'c', name: 'Driving licence', status: 'needed' as const },
  ];
  const html = renderToStaticMarkup(<BrowseJobDetailView state={{ kind: 'ready', job: { ...openJob, requirements } }} />);
  for (const label of ['Safety certificate: Approved', 'First aid: Pending', 'Driving licence: Needed', 'href="/certificates"']) {
    expect(html).toContain(label);
  }
  expect(renderToStaticMarkup(<BrowseJobDetailView state={{ kind: 'ready', job: openJob }} />)).not.toContain('href="/certificates"');
});
