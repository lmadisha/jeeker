// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => reply({ error: { code, message: status === 404 ? 'User not found.' : 'No' } }, status);
const target = '30000000-0000-4000-8000-000000000001';
const summary = {
  id: target,
  firstName: 'Zelda',
  lastInitial: 'Q',
  maskedPhone: '+27 ••• ••• 4567',
  roles: ['client'],
  adminLevel: null,
  suspended: false,
};
const detail = (over: object = {}) => ({
  user: {
    ...summary,
    userLevel: 2,
    idVerified: true,
    suspendedAt: null,
    createdAt: '2026-11-01T08:00:00.000Z',
    history: {
      jobsPosted: 3, bookingsAsClient: 2, bookingsAsWorker: 0, completedBookings: 1, openDisputes: 1, reportsAgainst: 4,
    },
    ...over,
  },
});

async function setup(responses: (Response | Error)[], adminLevel = 'moderator', selfId = 'me') {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const fetch = vi.fn();
  fetch
    .mockResolvedValueOnce(reply({ id: selfId, admin_level: adminLevel, suspended: false }))
    .mockResolvedValueOnce(
      reply({ queues: { jobsInReview: 0, openDisputes: 0, pendingVerifications: 0 } }),
    );
  for (const response of responses) {
    if (response instanceof Error) fetch.mockRejectedValueOnce(response);
    else fetch.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  sessionStorage.setItem('jeeker-admin-session', 'session');
  const buttons = () => [...container.querySelectorAll('button')];
  async function click(label: string) {
    const button = buttons().find((candidate) => candidate.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  }
  async function type(element: Element, value: string, proto: object = HTMLInputElement.prototype) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  async function search(q: string) {
    await type(container.querySelector('input')!, q);
    await click('Search');
  }
  await act(async () => root.render(<AdminApp />));
  const done = async () => {
    await act(async () => root.unmount());
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  };
  return { container, fetch, click, type, search, buttons, done };
}

test('every staff level sees the link, and a short search is refused before any request', async () => {
  for (const level of ['support', 'moderator', 'finance', 'super_admin']) {
    const { buttons, click, search, container, fetch, done } = await setup([], level);
    try {
      expect(buttons().some((button) => button.textContent === 'Find a user')).toBe(true);
      await click('Find a user');
      await search('a');
      expect(container.querySelector('[role=alert]')?.textContent).toContain('at least two letters');
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      await done();
    }
  }
});

test('searches, shows masked results, retries offline, and says when nothing matches', async () => {
  const { container, fetch, click, search, done } = await setup([
    new TypeError('Offline'),
    reply({ users: [summary, { ...summary, id: 'u2', suspended: true }] }),
    reply({ users: [] }),
  ]);
  try {
    await click('Find a user');
    await search(' zel ');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(String(fetch.mock.calls[2]![0])).toContain('/v1/admin/users?q=zel');
    expect(container.textContent).toContain('Zelda Q · +27 ••• ••• 4567');
    expect(container.textContent).toContain('Suspended');
    await search('+27821234567');
    expect(String(fetch.mock.calls.at(-1)![0])).toContain('q=%2B27821234567');
    expect(container.textContent).toContain('No user matches that search');
  } finally {
    await done();
  }
});

test('shows the account and history, and a moderator suspends with a reason, retrying on the same key', async () => {
  const { container, fetch, click, type, search, done } = await setup([
    reply({ users: [summary] }),
    reply(detail()),
    new TypeError('Offline'),
    reply({ user: { id: target, suspended: true } }),
    reply(detail({ suspended: true, suspendedAt: '2026-12-12T09:00:00.000Z' })),
  ]);
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    expect(container.textContent).toContain('+27 ••• ••• 4567');
    expect(container.textContent).toContain('Client');
    expect(container.textContent).toContain('Reports filed against them4');
    expect(container.textContent).toContain('Jobs posted3');

    await click('Suspend account');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Give a reason');
    await type(container.querySelector('textarea')!, ' Harassing workers ', HTMLTextAreaElement.prototype);
    await click('Suspend account');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('You are offline');
    await click('Suspend account');
    const [first, second] = [fetch.mock.calls[4]!, fetch.mock.calls[5]!];
    expect(first).toEqual(second);
    expect(first[0]).toContain(`/v1/admin/users/${target}/suspend`);
    expect(first[1].method).toBe('POST');
    expect(JSON.parse(String(first[1].body))).toEqual({ suspend: true, reason: 'Harassing workers' });
    expect(container.textContent).toContain('The account is suspended.');
    expect(container.textContent).toContain('Suspended since');
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Restore account')).toBe(true);
  } finally {
    await done();
  }
});

test('restores a suspended account, and shows refusals and a missing account', async () => {
  const { container, click, search, done } = await setup([
    reply({ users: [{ ...summary, suspended: true }] }),
    reply(detail({ suspended: true, suspendedAt: '2026-12-12T09:00:00.000Z' })),
    failure(403, 'forbidden'),
    reply({ user: { id: target, suspended: false } }),
    failure(404, 'not_found'),
    reply(detail()),
  ]);
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    await click('Restore account');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('may not do this');
    await click('Restore account');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('no longer exists');
    await click('Try again');
    expect(container.textContent).toContain('Suspend account');
  } finally {
    await done();
  }
});

test('support and finance only read; nobody gets buttons on their own row, and only a super admin on staff', async () => {
  for (const [level, over, expected] of [
    ['support', {}, false],
    ['finance', {}, false],
    ['moderator', { id: 'me' }, false],
    ['moderator', { adminLevel: 'support' }, false],
    ['super_admin', { adminLevel: 'support' }, true],
    ['super_admin', { id: 'me', adminLevel: 'super_admin' }, false],
  ] as const) {
    const { container, click, search, buttons, done } = await setup(
      [reply({ users: [summary] }), reply(detail(over))],
      level,
    );
    try {
      await click('Find a user');
      await search('zelda');
      await click('View Zelda Q');
      expect(container.textContent, level).toContain('Jobs posted');
      expect(buttons().some((button) => button.textContent === 'Suspend account'), level).toBe(expected);
    } finally {
      await done();
    }
  }
});

test('a support request opens the detail of the user who sent it, and Back returns to the queue', async () => {
  const request = {
    id: 'r1', userId: target, category: 'account', message: 'Help', status: 'open',
    bookingId: null, createdAt: '2026-12-01T08:00:00.000Z',
  };
  const { container, fetch, click, done } = await setup([reply({ requests: [request] }), reply(detail())], 'support');
  try {
    await click('Support requests');
    await click('View sender');
    expect(String(fetch.mock.calls[3]![0])).toContain(`/v1/admin/users/${target}`);
    expect(container.textContent).toContain('Jobs posted');
    await click('Back to support requests');
    expect(container.textContent).toContain('Help');
  } finally {
    await done();
  }
});

test('Back to results returns to the results with the search kept', async () => {
  const { container, click, search, done } = await setup([reply({ users: [summary] }), reply(detail())]);
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    await click('Back to results');
    expect(container.querySelector('input')?.value).toBe('zelda');
    expect(container.textContent).toContain('Zelda Q · +27 ••• ••• 4567');
  } finally {
    await done();
  }
});

test('nobody leaves an account while its suspension is being saved', async () => {
  const { container, fetch, click, type, search, buttons, done } = await setup([reply({ users: [summary] }), reply(detail())]);
  let finish!: (response: Response) => void;
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(reply(detail({ suspended: true, suspendedAt: '2026-12-12T09:00:00.000Z' })));
    const back = () => buttons().find((button) => button.textContent === 'Back to results')!;
    await type(container.querySelector('textarea')!, 'Harassing workers', HTMLTextAreaElement.prototype);
    await click('Suspend account');
    expect(back().disabled).toBe(true);
    await act(async () => finish(reply({ user: { id: target, suspended: true } })));
    expect(back().disabled).toBe(false);
    await click('Back to results');
    expect(container.textContent).toContain('Zelda Q · +27 ••• ••• 4567');
  } finally {
    await done();
  }
});

test('an account that is gone says so in the words of the console', async () => {
  const { container, click, search, done } = await setup([reply({ users: [summary] }), failure(404, 'not_found')]);
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    expect(container.querySelector('[role=alert]')?.textContent).toBe('That account no longer exists.');
  } finally {
    await done();
  }
});

test('an account opened from the search leads back to the results, also when it may not be read', async () => {
  const { container, click, search, buttons, done } = await setup([reply({ users: [summary] }), failure(403, 'forbidden')]);
  try {
    await click('Find a user');
    await search('zelda');
    await click('View Zelda Q');
    expect(buttons().map((button) => button.textContent)).toEqual(['Sign out', 'Back to results', 'Back to results']);
    await act(async () => buttons().at(-1)!.click());
    expect(container.textContent).toContain('Zelda Q · +27 ••• ••• 4567');
  } finally {
    await done();
  }
});
