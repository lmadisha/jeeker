// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { AdminApp } from './AdminApp';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => reply({ error: { code, message: 'No' } }, status);
const approve = {
  kind: 'admin',
  id: 'a1',
  action: 'id_document.approve',
  actorFirstName: 'Mo',
  targetType: 'id_document',
  targetId: 't1',
  details: {},
  createdAt: '2026-12-12T08:00:00.000Z',
};
const level = {
  kind: 'admin',
  id: 'a2',
  action: 'admin_level.set',
  actorFirstName: 'Sue',
  targetType: 'user',
  targetId: 'u1',
  details: { from: null, to: 'support' },
  createdAt: '2026-12-12T09:00:00.000Z',
};
const money = {
  kind: 'money',
  id: 'm1',
  type: 'hold',
  amountCents: 25000,
  currency: 'ZAR',
  bookingId: '12345678-aaaa',
  createdAt: '2026-12-12T07:00:00.000Z',
};
const staff = {
  staff: [
    { id: 'me', firstName: 'Sue', level: 'super_admin' },
    { id: '30000000-0000-4000-8000-000000000001', firstName: 'Mo', level: 'moderator' },
  ],
};

async function setup(responses: (Response | Error)[], adminLevel = 'super_admin') {
  const container = document.createElement('div');
  // A form submits only while it is in the document.
  document.body.append(container);
  const root = createRoot(container);
  const fetch = vi.fn();
  fetch
    .mockResolvedValueOnce(reply({ id: 'me', admin_level: adminLevel, suspended: false }))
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
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find(
      (candidate) => candidate.textContent === label,
    );
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  }
  async function change(
    element: Element,
    value: string,
    proto: object = HTMLInputElement.prototype,
  ) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
      element.dispatchEvent(
        new Event(proto === HTMLSelectElement.prototype ? 'change' : 'input', { bubbles: true }),
      );
    });
  }
  await act(async () => root.render(<AdminApp />));
  const done = async () => {
    await act(async () => root.unmount());
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  };
  return { container, fetch, click, change, done };
}

test('only a super admin sees the audit log link', async () => {
  const { container, done } = await setup([], 'moderator');
  try {
    expect(
      [...container.querySelectorAll('button')].some(
        (button) => button.textContent === 'Audit log and staff',
      ),
    ).toBe(false);
  } finally {
    await done();
  }
});

test('shows the log and staff, filters, loads more, and retries offline', async () => {
  const { container, fetch, click, change, done } = await setup([
    reply(staff),
    new TypeError('Offline'),
    reply({ entries: [level, approve], nextCursor: 'next' }),
    reply({ entries: [money], nextCursor: null }),
    reply({ entries: [money], nextCursor: null }),
  ]);
  try {
    await click('Audit log and staff');
    expect(container.textContent).toContain('Mo · moderator'.replace('moderator', 'Moderator'));
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Could not connect. Check your connection and try again.');
    await click('Try again');
    expect(container.textContent).toContain('Sue · Changed an admin level');
    expect(container.textContent).toContain('From no access to Support');
    expect(container.textContent).toContain('Mo · Approved an ID document');
    await click('Load more');
    expect(container.textContent).toContain('Payment held · R250 · 12345678');
    expect(String(fetch.mock.calls.at(-1)?.[0])).toContain('cursor=next');
    expect(
      [...container.querySelectorAll('button')].some(
        (button) => button.textContent === 'Load more',
      ),
    ).toBe(false);
    await change(
      [...container.querySelectorAll('select')].at(-1)!,
      'booking',
      HTMLSelectElement.prototype,
    );
    expect(String(fetch.mock.calls.at(-1)?.[0])).toContain('targetType=booking');
  } finally {
    await done();
  }
});

test('names a payment that was sent again, filters on it, and records a refund as recorded', async () => {
  const { container, fetch, click, change, done } = await setup([
    reply(staff),
    reply({ entries: [
      { ...approve, id: 'a3', action: 'refund.retry', targetType: 'refund' },
      { ...money, id: 'm2', type: 'refund' },
    ], nextCursor: null }),
    reply({ entries: [], nextCursor: null }),
  ]);
  try {
    await click('Audit log and staff');
    expect(container.textContent).toContain('Mo · Asked to send a refund again');
    expect(container.textContent).toContain('Refund recorded · R250');
    const filter = [...container.querySelectorAll('select')].at(-1)!;
    expect([...filter.options].map((option) => option.textContent)).toEqual(expect.arrayContaining(
      ['Refund retries', 'Payout retries', 'Returned payment retries'],
    ));
    await change(filter, 'refund', HTMLSelectElement.prototype);
    expect(String(fetch.mock.calls.at(-1)?.[0])).toContain('targetType=refund');
  } finally {
    await done();
  }
});

test('an empty log says so', async () => {
  const { container, click, done } = await setup([
    reply(staff),
    reply({ entries: [], nextCursor: null }),
  ]);
  try {
    await click('Audit log and staff');
    expect(container.textContent).toContain('Nothing has been recorded yet');
  } finally {
    await done();
  }
});

test('changes, removes and adds a level, retrying with the same key and showing refusals', async () => {
  const mo = '30000000-0000-4000-8000-000000000001';
  const { container, fetch, click, change, done } = await setup([
    reply(staff),
    reply({ entries: [], nextCursor: null }),
    new TypeError('Offline'),
    reply({ user: { id: mo, level: 'finance' } }),
    reply({ staff: staff.staff }),
    failure(409, 'not_staff_account'),
    failure(404, 'not_found'),
  ]);
  try {
    await click('Audit log and staff');
    expect(
      [...container.querySelectorAll('button')].some(
        (button) => button.textContent === 'Change Sue',
      ),
    ).toBe(false);
    await click('Change Mo');
    await change(
      container.querySelector('select[aria-label="Level for Mo"]')!,
      'finance',
      HTMLSelectElement.prototype,
    );
    await click('Save level');
    expect(container.textContent).toContain('You are offline');
    await click('Save level');
    const [first, second] = [fetch.mock.calls[4]!, fetch.mock.calls[5]!];
    expect(first).toEqual(second);
    expect(first[0]).toContain(`/v1/admin/users/${mo}/admin-level`);
    expect(first[1].method).toBe('PUT');
    expect(JSON.parse(String(first[1].body))).toEqual({ level: 'finance' });

    const input = () => container.querySelector('input')!;
    await change(input(), 'nope');
    await click('Add staff member');
    expect(container.textContent).toContain('Enter a valid user ID');
    await change(input(), '40000000-0000-4000-8000-000000000002');
    await click('Add staff member');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('client or worker');
    await click('Add staff member');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('No user has that ID');
  } finally {
    await done();
  }
});

test('removing access sends a null level', async () => {
  const mo = '30000000-0000-4000-8000-000000000001';
  const { fetch, click, done } = await setup([
    reply(staff),
    reply({ entries: [], nextCursor: null }),
    reply({ user: { id: mo, level: null } }),
    reply({ staff: [staff.staff[0]] }),
  ]);
  try {
    await click('Audit log and staff');
    await click('Remove access for Mo');
    expect(JSON.parse(String(fetch.mock.calls[4]?.[1]?.body))).toEqual({ level: null });
  } finally {
    await done();
  }
});
