import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { ForYouView } from './ForYou';

const onRetry = () => {};
const job = {
  id: 'first',
  category_id: 'events',
  category_name: 'Event setup',
  title: 'Set out tables',
  description: 'Twenty tables',
  starts_at: '2026-12-20T12:00:00Z',
  currency: 'ZAR' as const,
  price_cents: 25000,
  workers_needed: 2,
  urgent: false,
  distance_m: 1200,
  area: null,
  reason: { source: 'rules' as const, code: 'near_you' as const, params: { distance_m: 1200 } },
};

test('shows recommendations in API order with the browse detail links', () => {
  const html = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [job, { ...job, id: 'second', category_name: 'Gardening', title: 'Plant seedlings' }],
  }} />);
  for (const text of ['For you', 'Set out tables', 'Event setup', 'Gardening', 'R250.00', '1.2 km',
    'href="/browse/first"', 'href="/browse/second"']) expect(html).toContain(text);
  expect(html.indexOf('Set out tables')).toBeLessThan(html.indexOf('Plant seedlings'));
});

test('offers both places to go when there are no recommendations', () => {
  const html = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{ kind: 'ready', jobs: [] }} />);
  expect(html).toContain('No jobs match your categories yet');
  expect(html).toContain('href="/offerings/add"');
  expect(html).toContain('href="/browse"');
});

test('announces loading and shows retry when the request fails', () => {
  const loading = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{ kind: 'loading' }} />);
  const error = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{ kind: 'error', code: 'jobs_unavailable' }} />);
  expect(loading).toContain('role="status"');
  expect(error).toContain('Jobs are not available right now.');
  expect(error).toContain('Try again');
});

test('shows one reason line under each job, labelling AI text as a suggestion', () => {
  const html = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [job, { ...job, id: 'second', reason: { source: 'ai', text: 'Matches your table work' } },
      { ...job, id: 'third', reason: { source: 'rules', code: 'matches_category', params: { category: 'Gardening' } } }],
  }} />);
  for (const text of ['Close to you, 1.2 km away', 'Suggested: Matches your table work', 'Matches your Gardening work'])
    expect(html).toContain(text);
});
