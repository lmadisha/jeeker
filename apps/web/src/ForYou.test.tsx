// @vitest-environment jsdom

import { en } from '@jeeker/i18n';
import type { RecommendedJobCard } from '@jeeker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { ForYouView } from './ForYou';

const onRetry = () => {};
const savedJob = {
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
const job = { ...savedJob, requirements: [] };

test('shows recommendations in API order with the browse detail links', () => {
  const html = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [job, { ...job, id: 'second', category_name: 'Gardening', title: 'Plant seedlings' }],
  }} />);
  for (const text of ['For you', 'Set out tables', '1.2 km',
    'href="/browse/first"', 'href="/browse/second"']) expect(html).toContain(text);
  expect(html).toMatch(/R250(?![.,]?\d)/);
  expect(html.indexOf('Set out tables')).toBeLessThan(html.indexOf('Plant seedlings'));
  // For you says why, not which category.
  expect(html).not.toContain('Event setup');
});

test('a row reads title, price, details and reason inside one job link with an h2', () => {
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [{ ...job, urgent: true, area: 'Gardens' }],
  }} />);
  const links = screen.querySelectorAll('a[href="/browse/first"]');
  expect(links).toHaveLength(1);
  const link = links[0]!;
  expect(link.querySelector('h2')!.textContent).toBe('Set out tables');
  const read = link.textContent!;
  const order = ['Set out tables', 'R250', `${en.browseJobs.urgent} · `, '1.2 km · Gardens', 'Close to you']
    .map((part) => read.indexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

test('a saved card without a suburb or requirements draws, with no empty part', () => {
  const screen = document.createElement('div');
  const old = { ...savedJob, area: undefined };
  screen.innerHTML = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [old as unknown as RecommendedJobCard],
  }} />);
  const read = screen.querySelector('a[href="/browse/first"]')!.textContent!;
  expect(read).toContain('1.2 kmClose to you');
  expect(read).not.toContain('undefined');
  expect(screen.querySelector('a[href="/certificates"]')).toBeNull();
});

test.each([['', true], ['32px', false]])('at a root text size of "%s" the reason is held to one line: %s', (fontSize, oneLine) => {
  document.documentElement.style.fontSize = fontSize;
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{ kind: 'ready', jobs: [job] }} />);
  document.documentElement.style.fontSize = '';
  expect(screen.querySelector('.jk-job-reason') !== null).toBe(oneLine);
});

test('only an AI reason has the spark, hidden from screen readers', () => {
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{
    kind: 'ready', jobs: [job, { ...job, id: 'second', reason: { source: 'ai', text: 'Matches your table work' } }],
  }} />);
  expect(screen.querySelector('a[href="/browse/first"] svg')).toBeNull();
  const spark = screen.querySelector('a[href="/browse/second"] svg')!;
  expect(spark.getAttribute('aria-hidden')).toBe('true');
  expect(spark.getAttribute('width')).toBe('16');
});

test.each(['needed', 'pending', 'approved', 'none', 'saved'] as const)('For you shows certificate actions for %s requirements', (status) => {
  const name = 'First aid $& certificate';
  // An older cached row predates the required requirements field.
  const row: RecommendedJobCard = status === 'saved' ? savedJob as typeof job : {
    ...job, requirements: status === 'none' ? [] : [{ id: 'first-aid', name, status }],
  };
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<ForYouView onRetry={onRetry} state={{ kind: 'ready', jobs: [row] }} />);
  const jobLink = screen.querySelector('a[href="/browse/first"]')!;
  const certificates = screen.querySelector<HTMLAnchorElement>('a[href="/certificates"]');
  expect(jobLink.textContent).toContain(job.title);
  if (status === 'needed' || status === 'pending') {
    const label = status === 'needed' ? en.browseJobs.requirementNeeded : en.browseJobs.requirementPending;
    expect(jobLink.textContent?.endsWith(`${name}: ${label}`)).toBe(true);
    expect(certificates?.textContent).toBe(en.browseJobs.manageCertificates);
    expect(jobLink.nextElementSibling).toBe(certificates);
    expect(parseFloat(certificates!.style.minHeight)).toBeGreaterThanOrEqual(48);
  } else {
    expect(jobLink.textContent).not.toContain(name);
    expect(certificates).toBeNull();
  }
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
