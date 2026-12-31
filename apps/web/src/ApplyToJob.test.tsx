// @vitest-environment jsdom

import { ApiError, applyToJob, getMe, getOpenJob } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { jobStartLabel, type MeResponse, type OpenJobDetail } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import ApplyToJob, { ApplyToJobView } from './ApplyToJob';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), applyToJob: vi.fn(), getMe: vi.fn(), getOpenJob: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'job' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./location', () => ({
  getDeviceLocation: (load: (point: { lat: number; lng: number }) => void) => load({ lat: -26, lng: 28 }),
}));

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
    'Set out tables', 'What the client will see', 'Lebo',
    'Jobs completed: 4', 'No reviews yet', 'optional', 'maxLength="500"', 'href="/browse/job"',
  ]) expect(html).toContain(label);
  for (const amount of [/R250(?![.,]?\d)/, /R100(?![.,]?\d)/]) expect(html).toMatch(amount);
});

const page = (state: Parameters<typeof ApplyToJobView>[0]['state'], queued?: boolean) => {
  const screen = document.createElement('div');
  screen.innerHTML = renderToStaticMarkup(<ApplyToJobView id={job.id} state={state} note="" queued={queued} />);
  return screen;
};
const ready = { kind: 'ready', job: { ...job, area: 'Gardens' }, firstName: 'Lebo' } as const;

test('the job heads the page under Apply, and the column repeats it', () => {
  const screen = page(ready);
  const details = `${jobStartLabel(job.starts_at)} · Gardens`;
  const head = screen.querySelector('h1')!.nextElementSibling!;
  expect(head.classList).toContain('jk-no-column');
  expect(head.querySelector('h2')!.textContent).toBe('Set out tables');
  expect(head.textContent).toBe(`Set out tablesR250${details}`);
  expect(screen.querySelector('.jk-action-summary')!.textContent).toBe(`${en.browseJobs.applyingFor}Set out tables${details}R250`);
});

test('Send is the one main button, in the bar', () => {
  const screen = page(ready);
  expect(screen.querySelectorAll('.jk-btn-primary')).toHaveLength(1);
  expect(screen.querySelector('.jk-action-button button')!.textContent).toBe(en.browseJobs.sendApplication);
});

test('there is no button while queued, sent, applied, blocked, missing or loading', () => {
  const send: string[] = [en.browseJobs.sendApplication, en.browseJobs.sendingApplication, en.postJob.retry];
  for (const [screen, instead] of [
    [page(ready, true), en.offlineQueue.applicationWaiting],
    [page({ kind: 'sent', applicationId: 'application' }), en.browseJobs.applicationSent],
    [page({ ...ready, job: { ...job, applied: true } }), en.errors.already_applied],
    [page({ kind: 'alreadyApplied' }), en.errors.already_applied],
    [page({ kind: 'blocked', code: 'job_not_open' }), en.browseJobs.notOpen],
    [page({ kind: 'notFound' }), en.browseJobs.notOpen],
    [page({ kind: 'loading' }), en.browseJobs.loadingDetail],
  ] as const) {
    expect([...screen.querySelectorAll('button')].filter((button) => send.includes(button.textContent!))).toEqual([]);
    expect(screen.textContent).toContain(instead);
  }
});

test('each failed send scrolls its text into view', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
  vi.mocked(getOpenJob).mockResolvedValue(job);
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(applyToJob).mockRejectedValue(new ApiError(500, 'unknown', 'Failed'));
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ApplyToJob />));
    const button = container.querySelector<HTMLButtonElement>('.jk-action-button button')!;
    await act(async () => button.click());
    expect(button.textContent).toBe(en.postJob.retry);
    expect(scrolled).toHaveBeenCalledTimes(1);
    await act(async () => button.click());
    expect(applyToJob).toHaveBeenCalledTimes(2);
    expect(scrolled).toHaveBeenCalledTimes(2);
    expect(scrolled.mock.contexts[1]).toBe(container.querySelector('[role="alert"]'));
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

test.each([false, true])('a loaded closed job has no Send button (applied: %s)', async (applied) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getOpenJob).mockResolvedValue({ ...job, applications_closed: true, applied, application_id: applied ? 'application' : undefined });
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ApplyToJob />));
    expect(container.textContent).toContain(applied ? en.errors.already_applied : en.errors.applications_closed);
    expect(container.textContent).not.toContain(applied ? en.errors.applications_closed : en.errors.already_applied);
    expect(container.querySelector('.jk-action-button button')).toBeNull();
    expect(container.querySelector(applied ? 'a[href="/chats/application"]' : 'a[href="/browse"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

test('a failed send keeps its text before the back link, and the button says Try again', () => {
  const screen = page({ ...ready, failed: true });
  const error = screen.querySelector('[role="alert"]')!;
  expect(error.nextElementSibling!.getAttribute('href')).toBe('/browse/job');
  expect(screen.querySelector('.jk-action-button button')!.textContent).toBe(en.postJob.retry);
  expect(screen.querySelector('textarea')!.disabled).toBe(true);
});

test('a send refused for too many changes asks to wait, keeps the note and retries with the same key', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(getOpenJob).mockResolvedValue(job);
  vi.mocked(getMe).mockResolvedValue({ first_name: 'Lebo' } as MeResponse);
  vi.mocked(applyToJob).mockReset().mockRejectedValue(new ApiError(429, 'rate_limited', 'Too many changes.'));
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ApplyToJob />));
    const field = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Kept note');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const button = container.querySelector<HTMLButtonElement>('.jk-action-button button')!;
    await act(async () => button.click());
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(en.errors.rate_limited);
    expect(container.querySelector('textarea')!.value).toBe('Kept note');
    await act(async () => button.click());
    const [first, second] = vi.mocked(applyToJob).mock.calls;
    expect(second![3]).toBe(first![3]);
    expect(second![2]).toEqual({ note: 'Kept note' });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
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
