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
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const failure = (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: status >= 500 ? 'Reports are temporarily unavailable.' : 'No' } }), { status });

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
