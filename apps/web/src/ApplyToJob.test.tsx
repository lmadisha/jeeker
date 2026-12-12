import type { OpenJobDetail } from '@jeeker/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { ApplyToJobView } from './ApplyToJob';

const job: OpenJobDetail = {
  id: 'job', category_id: 'event', category_name: 'Event setup', title: 'Set out tables',
  description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', price_cents: 25000,
  currency: 'ZAR', workers_needed: 2, urgent: true, distance_m: 400, area: null,
  client_rating: null, applied: false, requirements: [],
  my_offering: { rate_cents: 10000, currency: 'ZAR', jobs_completed: 4, rating_avg: null },
};
const render = (state: Parameters<typeof ApplyToJobView>[0]['state']) =>
  renderToStaticMarkup(<ApplyToJobView id={job.id} state={state} note="" />);

test('previews the job, first name and offering numbers and limits the optional note', () => {
  const html = render({ kind: 'ready', job, firstName: 'Lebo' });
  for (const label of [
    'Set out tables', 'R250.00', 'What the client will see', 'Lebo', 'R100.00',
    'Jobs completed: 4', 'No reviews yet', 'optional', 'maxLength="500"', 'href="/browse/job"',
  ]) expect(html).toContain(label);
});

test('disables Send when the worker has no active offering', () => {
  const html = render({ kind: 'ready', job: { ...job, my_offering: null }, firstName: 'Lebo' });
  expect(html).toContain('Add this job type to your profile first.');
  expect(html).toMatch(/<button[^>]* disabled[^>]*>Send application/);
});

test('shows a confirmation and chat and browse links after sending', () => {
  const html = render({ kind: 'sent', applicationId: 'application' });
  expect(html).toContain('Application sent');
  expect(html).toContain('href="/chats/application"');
  expect(html).toContain('href="/browse"');
  expect(html).not.toContain('Send application');
});

test('replaces the form with Already applied for both a loaded application and a conflicting write', () => {
  for (const state of [
    { kind: 'ready', job: { ...job, applied: true }, firstName: 'Lebo' },
    { kind: 'alreadyApplied' },
  ] as const) {
    const html = render(state);
    expect(html).toContain('Already applied');
    expect(html).not.toContain('Send application');
  }
});

test('explains a missing certificate and disables Send until every requirement is approved', () => {
  const requirements = [{ id: 'a', name: 'Safety certificate', status: 'needed' as const }];
  const html = render({ kind: 'ready', job: { ...job, requirements }, firstName: 'Lebo' });
  expect(html).toContain('Safety certificate: Needed');
  expect(html).toContain('Add the certificates this job needs first.');
  expect(html).toMatch(/<button[^>]* disabled[^>]*>Send application/);
  const approved = render({ kind: 'ready', job: { ...job, requirements: [{ ...requirements[0]!, status: 'approved' }] }, firstName: 'Lebo' });
  expect(approved).not.toContain('Add the certificates this job needs first.');
  expect(approved).not.toMatch(/<button[^>]* disabled[^>]*>Send application/);
  expect(render({ kind: 'blocked', code: 'requirement_missing' })).toContain('Add the certificates this job needs first.');
});

test('FR-02 shows Not allowed yet with a link to S-06 when the ID is not verified', () => {
  const html = render({ kind: 'blocked', code: 'id_not_verified' });
  expect(html).toContain('Not allowed yet');
  expect(html).toContain('href="/verify-id"');
});
