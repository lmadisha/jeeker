import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { BrowseJobsView } from './BrowseJobs';

const noop = () => {};
const props = { query: '', onQuery: noop, onSearch: noop, onRetry: noop, onMore: noop, onHome: noop };

test('shows job rows with category, local start, pay, distance, and urgency', () => {
  const job = {
    id: 'job', title: 'Set out tables', category_id: 'event', category_name: 'Event setup',
    description: 'Twenty tables', starts_at: new Date(2026, 11, 20, 12).toISOString(), currency: 'ZAR' as const,
    price_cents: 25000, workers_needed: 2, urgent: true, distance_m: 400,
  };
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{
    kind: 'ready', page: { jobs: [job, { ...job, id: 'second', distance_m: 1200, urgent: false }], next_cursor: 'next' },
  }} />);
  for (const label of ['Set out tables', 'Event setup', '2026-12-20', 'R250.00', '400 m', '1.2 km',
    en.browseJobs.urgent, en.browseJobs.loadMore]) expect(html).toContain(label);
});

test('shows an empty state once location and the feed have loaded', () => {
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{ kind: 'ready', page: { jobs: [], next_cursor: null } }} />);
  expect(html).toContain(en.browseJobs.empty);
  expect(html).not.toContain(en.browseJobs.loadMore);
});

test('shows a retry when location is denied or unavailable', () => {
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{ kind: 'locationError' }} />);
  expect(html.replaceAll('&#x27;', "'")).toContain(en.browseJobs.locationError);
  expect(html).toContain(en.postJob.retry);
  expect(html).not.toContain(en.browseJobs.searchLabel);
});
