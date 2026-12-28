import { en } from '@jeeker/i18n';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { BrowseFilters, BrowseJobsView } from './BrowseJobs';
import { Select, type SelectProps } from './components/Select';

const noop = () => {};
const props = { query: '', onQuery: noop, onSearch: noop, onRetry: noop, onMore: noop };

test('shows job rows with category, local start, pay, distance, and urgency', () => {
  const job = {
    id: 'job', title: 'Set out tables', category_id: 'event', category_name: 'Event setup',
    description: 'Twenty tables', starts_at: new Date(2026, 11, 20, 12).toISOString(), currency: 'ZAR' as const,
    price_cents: 25000, workers_needed: 2, urgent: true, distance_m: 0, area: null,
  };
  const html = renderToStaticMarkup(<BrowseJobsView {...props} state={{
    kind: 'ready', page: { jobs: [job, { ...job, id: 'second', distance_m: 2000, urgent: false }], next_cursor: 'next' },
  }} />);
  for (const label of ['Set out tables', 'Event setup', 'Sun 20 Dec, 12:00', 'Less than 1 km', '2 km',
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
  const onChange = vi.fn();
  const panel = BrowseFilters({
    draft, categories: [{ id: 'event', name: 'Event setup', needs_review: false, requirements: [] }],
    onChange, onApply, onClear, onRetryCategories: noop,
  });
  expect(renderToStaticMarkup(panel)).toContain('Event setup');
  panel.props.onSubmit({ preventDefault: noop });
  const [category, distance, date] = selects(panel.props.children);
  expect(category!.props.options.map((option) => option.value)).toEqual(['', 'event']);
  expect(distance!.props.options[0]).toEqual({ value: '', label: en.browseJobs.any });
  expect(date!.props.options.map((option) => option.value)).toEqual(['', 'today', 'week']);
  distance!.props.onChange('10');
  expect(onChange).toHaveBeenCalledWith({ ...draft, distance: '10' });
  expect(onApply).toHaveBeenCalledWith({
    category_id: 'event', max_distance_km: 5, starts_before: expect.any(String), min_price_cents: 25000,
  });
  const clear = findButton(panel.props.children, en.browseJobs.clear);
  expect(clear).toBeDefined();
  clear?.props.onClick();
  expect(onClear).toHaveBeenCalledOnce();
});

function selects(children: ReactNode): ReactElement<SelectProps>[] {
  return Children.toArray(children).filter((child): child is ReactElement<SelectProps> => isValidElement(child) && child.type === Select);
}

function findButton(children: ReactNode, label: string): ReactElement<{ label: string; onClick(): void }> | undefined {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode; label: string; onClick(): void }>(child)) continue;
    if (child.props.label === label) return child;
    const found = findButton(child.props.children, label);
    if (found) return found;
  }
}
