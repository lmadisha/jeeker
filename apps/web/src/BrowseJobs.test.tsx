import { en } from '@jeeker/i18n';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { BrowseFilters, BrowseJobsView } from './BrowseJobs';

const noop = () => {};
const props = { query: '', onQuery: noop, onSearch: noop, onRetry: noop, onMore: noop };

test('shows job rows with category, local start, pay, distance, and urgency', () => {
  const job = {
    id: 'job', title: 'Set out tables', category_id: 'event', category_name: 'Event setup',
    description: 'Twenty tables', starts_at: new Date(2026, 11, 20, 12).toISOString(), currency: 'ZAR' as const,
    price_cents: 25000, workers_needed: 2, urgent: true, distance_m: 400, area: null,
  };
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{
    kind: 'ready', page: { jobs: [job, { ...job, id: 'second', distance_m: 1200, urgent: false }], next_cursor: 'next' },
  }} />);
  for (const label of ['Set out tables', 'Event setup', 'Sun 20 Dec, 12:00', '400 m', '1.2 km',
    en.browseJobs.urgent, en.browseJobs.loadMore]) expect(html).toContain(label);
  expect(html).toMatch(/R250(?![.,]?\d)/);
});

test('shows an empty state once location and the feed have loaded', () => {
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{ kind: 'ready', page: { jobs: [], next_cursor: null } }} />);
  expect(html).toContain(en.browseJobs.empty);
  expect(html).not.toContain(en.browseJobs.loadMore);
});

test('shows a retry when location is denied or unavailable', () => {
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{ kind: 'locationError' }} />);
  expect(html.replaceAll('&#x27;', "'")).toContain(en.browseJobs.locationError);
  expect(html).toContain(en.screenState.checkAgain);
  expect(html).not.toContain(en.browseJobs.searchLabel);
});

test('the filter panel lets workers apply or clear their draft', () => {
  const draft = { category: 'event', distance: '5', date: 'today' as const, minimumPay: '250' };
  const onApply = vi.fn();
  const onClear = vi.fn();
  const panel = BrowseFilters({
    draft, categories: [{ id: 'event', name: 'Event setup', needs_review: false, requirements: [] }],
    onChange: noop, onApply, onClear, onRetryCategories: noop,
  });
  expect(renderToStaticMarkup(panel)).toContain('Event setup');
  panel.props.onSubmit({ preventDefault: noop });
  expect(onApply).toHaveBeenCalledWith({
    category_id: 'event', max_distance_km: 5, starts_before: expect.any(String), min_price_cents: 25000,
  });
  const clear = findButton(panel.props.children, en.browseJobs.clear);
  expect(clear).toBeDefined();
  clear?.props.onClick();
  expect(onClear).toHaveBeenCalledOnce();
});

function findButton(children: ReactNode, label: string): ReactElement<{ label: string; onClick(): void }> | undefined {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode; label: string; onClick(): void }>(child)) continue;
    if (child.props.label === label) return child;
    const found = findButton(child.props.children, label);
    if (found) return found;
  }
}
