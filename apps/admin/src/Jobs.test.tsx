// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const item = {
  id: 'fixture', title: 'Mow the lawn', description: 'Front lawn.', categoryName: 'Gardening',
  startsAt: '2099-01-01T08:00:00.000Z', priceCents: 25000, currency: 'ZAR', area: 'Sea Point',
  clientFirstName: 'Ari', createdAt: '2026-12-12T08:00:00.000Z',
};
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

async function setup(responses: (Response | Error)[], level = 'moderator') {
  const container = document.createElement('div');
  const root = createRoot(container);
  const fetch = vi.fn();
  fetch.mockResolvedValueOnce(reply({ id: 'staff', admin_level: level, suspended: false }))
    .mockResolvedValueOnce(reply({ queues: { jobsInReview: 1, openDisputes: 0, pendingVerifications: 0 } }));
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
  await act(async () => root.render(<AdminApp />));
  const done = async () => {
    await act(async () => root.unmount());
    sessionStorage.clear();
    vi.unstubAllGlobals();
  };
  return { container, fetch, click, done };
}

test('a moderator opens the queue from the tile, retries offline, and retries a removal with the same key', async () => {
  const { container, fetch, click, done } = await setup([
    new TypeError('Offline'),
    reply({ jobs: [item] }),
    new TypeError('Offline'),
    reply({ job: { id: item.id, status: 'cancelled' } }),
  ]);
  try {
    await click('Jobs in review');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('Mow the lawn');
    await click('Review Mow the lawn');
    expect(container.textContent).toContain('Sea Point');
    expect(container.textContent).toMatch(/R250(?![.,]?\d)/);
    expect(container.textContent).not.toContain('Private Road');
    expect(container.textContent).not.toContain('Status:');
    await click('Remove');
    await click('Confirm removal');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Enter a reason');
    const reason = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reason, 'Not allowed');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('Do not copy personal details');
    await click('Try again');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Try again');
    expect(fetch.mock.calls[4]).toEqual(fetch.mock.calls[5]);
    expect(String(fetch.mock.calls[5]?.[0])).toContain('/v1/admin/jobs/fixture/decision');
    expect(JSON.parse(String(fetch.mock.calls[5]?.[1]?.body))).toEqual({ decision: 'remove', reason: 'Not allowed' });
    expect(container.textContent).toContain('No jobs are waiting for review');
  } finally {
    await done();
  }
});

test('releasing removes the job from the list', async () => {
  const { container, click, done } = await setup([reply({ jobs: [item] }), reply({ job: { id: item.id, status: 'open' } })]);
  try {
    await click('Jobs in review');
    await click('Review Mow the lawn');
    await click('Release');
    await click('Confirm release');
    expect(container.textContent).toContain('No jobs are waiting for review');
  } finally {
    await done();
  }
});

test.each([
  [409, 'already_decided', 'Someone already decided this job', false],
  [409, 'job_expired', 'start time has passed', false],
  [403, 'forbidden', 'You cannot review your own jobs', true],
])('a %i %s result hides the form, and the row is dropped only when it is gone', async (status, code, text, stays) => {
  const { container, click, done } = await setup([
    reply({ jobs: [item] }),
    new Response(JSON.stringify({ error: { code, message: 'No' } }), { status }),
  ]);
  try {
    await click('Jobs in review');
    await click('Review Mow the lawn');
    await click('Release');
    await click('Confirm release');
    expect(container.querySelector('[role=alert]')?.textContent).toContain(text);
    expect(container.querySelector('form')).toBeNull();
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Try again')).toBe(false);
    await click('Back to the list');
    expect(container.textContent).toContain(stays ? 'Mow the lawn' : 'No jobs are waiting for review');
  } finally {
    await done();
  }
});

test('support staff see the tile without a link', async () => {
  const { container, done } = await setup([], 'support');
  try {
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Jobs in review')).toBe(false);
    expect(container.textContent).toContain('Jobs in review');
  } finally {
    await done();
  }
});
