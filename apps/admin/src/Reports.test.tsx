// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const item = {
  id: 'fixture', reason: 'harassment', details: 'Rude to me', reporterFirstName: 'Ari', openForTarget: 2,
  target: { type: 'user', id: 'user-1', firstName: 'Wen' }, createdAt: '2026-12-12T08:00:00.000Z',
};
const jobItem = {
  id: 'job-report', reason: 'unsafe', details: null, reporterFirstName: null, openForTarget: 1,
  target: { type: 'job', id: 'job-1', title: 'Mow the lawn' }, createdAt: '2026-12-12T09:00:00.000Z',
};
const job = {
  id: jobItem.target.id, title: jobItem.target.title, description: 'Front lawn.', categoryName: 'Gardening',
  startsAt: '2099-01-01T08:00:00.000Z', priceCents: 25000, currency: 'ZAR', area: 'Sea Point',
  clientFirstName: 'Wen', createdAt: jobItem.createdAt, status: 'open', hasLiveBooking: false,
};
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const failure = (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: status >= 500 ? 'Reports are temporarily unavailable.' : 'No' } }), { status });
const actioned = () => reply({ report: { id: jobItem.id, status: 'actioned' } });
const removed = () => reply({ job: { id: job.id, status: 'cancelled' } });

async function setup(responses: (Response | Error)[], level = 'moderator') {
  const container = document.createElement('div');
  const root = createRoot(container);
  const fetch = vi.fn();
  fetch.mockResolvedValueOnce(reply({ id: 'staff', admin_level: level, suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0, openReports: 2 } }));
  for (const response of responses) {
    if (response instanceof Error) fetch.mockRejectedValueOnce(response);
    else fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  }
  async function type(value: string) {
    const note = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, value);
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await act(async () => root.render(<AdminApp />));
  const done = async () => {
    await act(async () => root.unmount());
    sessionStorage.clear();
    vi.unstubAllGlobals();
  };
  return { container, fetch, click, type, done };
}

test('a moderator opens the queue from the tile, retries offline, and retries a decision with the same key', async () => {
  const { container, fetch, click, type, done } = await setup([
    new TypeError('Offline'),
    reply({ reports: [item, jobItem] }),
    new TypeError('Offline'),
    reply({ report: { id: item.id, status: 'actioned' } }),
  ]);
  try {
    await click('Open reports');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('User Wen');
    expect(container.textContent).toContain('Job Mow the lawn');
    await click('Review report about User Wen');
    expect(container.textContent).not.toContain('View job');
    expect(container.textContent).toContain('Reported by: Ari');
    expect(container.textContent).toContain('Reason: Harassment');
    expect(container.textContent).toContain('Rude to me');
    expect(container.textContent).toContain('User id: user-1');
    expect(container.textContent).toContain('Open reports about this user: 2');
    await click('Action');
    await type('Warned');
    expect(container.textContent).toContain('Do not copy personal details');
    await click('Confirm action');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Try again');
    expect(fetch.mock.calls[4]).toEqual(fetch.mock.calls[5]);
    expect(String(fetch.mock.calls[5]?.[0])).toContain('/v1/admin/reports/fixture/decision');
    expect(JSON.parse(String(fetch.mock.calls[5]?.[1]?.body))).toEqual({ decision: 'action', note: 'Warned' });
    expect(container.textContent).not.toContain('User Wen');
    expect(container.textContent).toContain('Job Mow the lawn');
  } finally {
    await done();
  }
});

async function openJobReport(responses: (Response | Error)[]) {
  const screen = await setup([reply({ reports: [jobItem] }), ...responses]);
  await screen.click('Open reports');
  await screen.click('Review report about Job Mow the lawn');
  return screen;
}

test('removes an open job, retries with the same key, and returns to the report draft before actioning it', async () => {
  const { container, fetch, click, type, done } = await openJobReport([
    reply({ job }), new TypeError('Offline'), removed(), actioned(),
  ]);
  try {
    await click('Action');
    await type('Unsafe equipment');
    await click('View job');
    expect(fetch.mock.calls[3]?.[0]).toContain('/v1/admin/jobs/job-1');
    expect(container.textContent).toContain('Status: Open');
    expect(container.textContent).not.toContain('Release');
    await click('Remove');
    await type('Unsafe equipment reported');
    await click('Confirm removal');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Try again');
    const [url, request] = fetch.mock.calls[4]!;
    expect(url).toContain('/v1/admin/jobs/job-1/decision');
    expect(new Headers(request.headers).get('Idempotency-Key')).toBeTruthy();
    expect(fetch.mock.calls[5]).toEqual(fetch.mock.calls[4]);
    expect(JSON.parse(request.body)).toEqual({
      decision: 'remove', reason: 'Unsafe equipment reported', expectedStatus: 'open',
    });
    expect(container.querySelector('[role=status]')?.textContent).toBe('The job was removed. You can now decide the report.');
    expect(container.querySelector('textarea')?.value).toBe('Unsafe equipment');
    await click('Confirm action');
    expect(JSON.parse(fetch.mock.calls[6]?.[1]?.body)).toEqual({ decision: 'action', note: 'Unsafe equipment' });
    expect(container.textContent).toContain('No reports are waiting for review');
  } finally {
    await done();
  }
});

test.each(['remove the job', 'go back to the list'])('an actioned report stays open so staff can %s', async (next) => {
  const { container, click, type, done } = await openJobReport([actioned(), reply({ job }), removed()]);
  try {
    await click('Action');
    await click('Confirm action');
    expect(container.querySelector('[role=status]')?.textContent).toBe('Report actioned. If the job must come down, view it and remove it.');
    expect(container.querySelector('form')).toBeNull();
    if (next === 'remove the job') {
      await click('View job');
      await click('Remove');
      await type('Unsafe equipment reported');
      await click('Confirm removal');
    } else {
      await click('Back to the list');
    }
    expect(container.textContent).toContain('No reports are waiting for review');
  } finally {
    await done();
  }
});

test.each([[409, 'already_decided'], [403, 'forbidden']])('removing the job of a report that answered %i goes back to the list', async (status, code) => {
  const { container, click, type, done } = await openJobReport([failure(status, code), reply({ job }), removed()]);
  try {
    await click('Action');
    await click('Confirm action');
    await click('View job');
    await click('Remove');
    await type('Unsafe equipment reported');
    await click('Confirm removal');
    expect(container.querySelector('h1')?.textContent).toBe('Open reports');
    expect(container.textContent).not.toContain('You can now decide the report');
  } finally {
    await done();
  }
});

test.each([
  ['open', true, 'Open', 'This job has a live booking, so it cannot be removed.'],
  ['filled', false, 'Filled', null],
  ['cancelled', false, 'Cancelled', null],
])('a %s job with hasLiveBooking=%s has no decision buttons', async (status, hasLiveBooking, label, notice) => {
  const { container, click, done } = await openJobReport([reply({ job: { ...job, status, hasLiveBooking } })]);
  try {
    await click('View job');
    expect(container.textContent).toContain(`Status: ${label}`);
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Sign out', 'Back to the report']);
    if (notice) expect(container.textContent).toContain(notice);
    else expect(container.textContent).not.toContain('has a live booking');
  } finally {
    await done();
  }
});

test('a job that is no longer removable returns to the report without recording a removal', async () => {
  const { container, click, type, done } = await openJobReport([reply({ job }), failure(409, 'job_not_open')]);
  try {
    await click('View job');
    await click('Remove');
    await type('Unsafe equipment reported');
    await click('Confirm removal');
    expect(container.querySelector('[role=alert]')?.textContent).toBe('This job is no longer open, or it now has a live booking. It was not removed.');
    await click('Back to the report');
    expect(container.textContent).toContain('Job Mow the lawn');
    expect(container.textContent).not.toContain('The job was removed.');
  } finally {
    await done();
  }
});

test.each(['Remove', 'Release'])('a held job can be decided from a report with %s', async (decision) => {
  const { container, fetch, click, type, done } = await openJobReport([
    reply({ job: { ...job, status: 'in_review' } }),
    decision === 'Remove' ? removed() : reply({ job: { id: job.id, status: 'open' } }),
  ]);
  try {
    await click('View job');
    expect(container.textContent).toContain('Status: In review');
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual(
      ['Sign out', 'Back to the report', 'Release', 'Remove'],
    );
    await click(decision);
    if (decision === 'Remove') {
      await type('Unsafe equipment reported');
      await click('Confirm removal');
      expect(JSON.parse(fetch.mock.calls[4]?.[1]?.body)).toEqual({ decision: 'remove', reason: 'Unsafe equipment reported' });
      expect(container.textContent).toContain('The job was removed.');
    } else {
      await click('Confirm release');
      expect(JSON.parse(fetch.mock.calls[4]?.[1]?.body)).toEqual({ decision: 'release' });
      expect(container.textContent).toContain('Job Mow the lawn');
      expect(container.textContent).not.toContain('The job was removed.');
    }
  } finally {
    await done();
  }
});

test('job lookup shows the report title while loading and lets staff retry an error and an offline request', async () => {
  const { container, fetch, click, done } = await openJobReport([]);
  let finish!: (response: Response) => void;
  fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply({ job }));
  try {
    await click('View job');
    expect(container.querySelector('h1')?.textContent).toBe(job.title);
    expect(container.querySelector('[role=status]')?.textContent).toBe('Loading the job…');
    await act(async () => finish(failure(404, 'not_found')));
    expect(container.querySelector('h1')?.textContent).toBe(job.title);
    expect(container.querySelector('[role=alert]')?.textContent).toBe('No');
    await click('Try again');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('Status: Open');
  } finally {
    await done();
  }
});

test.each([
  [403, 'You cannot review your own jobs.'],
  [401, 'Your session has ended. Sign in again to continue.'],
])('a job lookup handles HTTP %i', async (status, message) => {
  const { container, click, done } = await openJobReport([failure(status, 'forbidden')]);
  try {
    await click('View job');
    expect(container.textContent).toContain(message);
    if (status === 403) {
      await click('Back to the report');
      expect(container.textContent).toContain('Job Mow the lawn');
    } else {
      expect(sessionStorage.getItem('jeeker-admin-session')).toBeNull();
    }
  } finally {
    await done();
  }
});

test('viewing a job preserves the report retry key and is disabled while the report decision saves', async () => {
  const { container, fetch, click, type, done } = await openJobReport([]);
  let loseConnection!: (error: Error) => void;
  fetch.mockImplementationOnce(() => new Promise<Response>((_, reject) => { loseConnection = reject; }))
    .mockResolvedValueOnce(reply({ job }))
    .mockResolvedValueOnce(actioned());
  try {
    await click('Action');
    await type('Unsafe equipment');
    await click('Confirm action');
    expect([...container.querySelectorAll('button')].find((button) => button.textContent === 'View job')?.disabled).toBe(true);
    await act(async () => loseConnection(new TypeError('Offline')));
    await click('View job');
    await click('Back to the report');
    expect(container.querySelector('textarea')?.value).toBe('Unsafe equipment');
    await click('Try again');
    expect(fetch.mock.calls[5]).toEqual(fetch.mock.calls[3]);
  } finally {
    await done();
  }
});

test('dismissing without a note sends no note, and the last report leaves the empty state', async () => {
  const { container, fetch, click, done } = await setup([
    reply({ reports: [jobItem] }),
    reply({ report: { id: jobItem.id, status: 'dismissed' } }),
  ]);
  try {
    await click('Open reports');
    await click('Review report about Job Mow the lawn');
    expect(container.textContent).toContain('The reporter gave no details.');
    expect(container.textContent).toContain('Job id: job-1');
    await click('Dismiss');
    await click('Confirm dismissal');
    expect(JSON.parse(String(fetch.mock.calls[3]?.[1]?.body))).toEqual({ decision: 'dismiss' });
    expect(container.textContent).toContain('No reports are waiting for review');
  } finally {
    await done();
  }
});

test('shows an empty queue and a load error with retry', async () => {
  const { container, click, done } = await setup([failure(500, 'internal_error'), reply({ reports: [] })]);
  try {
    await click('Open reports');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Reports are temporarily unavailable.');
    await click('Try again');
    expect(container.textContent).toContain('No reports are waiting for review');
  } finally {
    await done();
  }
});

test.each([
  [409, 'already_decided', 'Someone already decided this report', false],
  [403, 'forbidden', 'You cannot decide a report that involves you', true],
])('a %i %s result hides the form, and the row is dropped only when it is gone', async (status, code, text, stays) => {
  const { container, click, done } = await setup([reply({ reports: [item] }), failure(status, code)]);
  try {
    await click('Open reports');
    await click('Review report about User Wen');
    await click('Dismiss');
    await click('Confirm dismissal');
    expect(container.querySelector('[role=alert]')?.textContent).toContain(text);
    expect(container.querySelector('form')).toBeNull();
    await click('Back to the list');
    expect(container.textContent).toContain(stays ? 'User Wen' : 'No reports are waiting for review');
  } finally {
    await done();
  }
});

test('support staff see the tile without a link', async () => {
  const { container, done } = await setup([], 'support');
  try {
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Open reports')).toBe(false);
    expect(container.textContent).toContain('Open reports');
  } finally {
    await done();
  }
});
