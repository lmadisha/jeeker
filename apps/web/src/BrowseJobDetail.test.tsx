import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { BrowseJobDetailView } from './BrowseJobDetail';

const openJob = {
  id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables',
  description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', price_cents: 25000,
  currency: 'ZAR' as const, workers_needed: 2, urgent: true, distance_m: 400, area: 'Gardens',
  client_rating: null, applied: false, my_offering: null, requirements: [],
};

test('renders the public area, rounded distance and rating placeholder', () => {
  const html = renderToStaticMarkup(<BrowseJobDetailView state={{ kind: 'ready', job: openJob }} />);
  for (const label of ['Gardens', '400 m', 'No reviews yet']) expect(html).toContain(label);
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
