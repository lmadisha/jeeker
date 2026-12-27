// @vitest-environment jsdom

import { listNotifications } from '@jeeker/api-client';
import { NOTIFICATIONS_POLL_SECONDS } from '@jeeker/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import Notifications, { BellLink, NotificationsView } from './Notifications';

vi.mock('@jeeker/api-client', async (load) => ({
  ...await load<typeof import('@jeeker/api-client')>(), listNotifications: vi.fn(),
}));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session' }) }));
vi.mock('./useChatVisible', () => ({ useChatVisible: () => true }));

const base = { read_at: null, created_at: '2026-12-11T11:00:00Z' };

test('shows loading, empty, offline and error states', () => {
  const render = (props: Parameters<typeof NotificationsView>[0]) => renderToStaticMarkup(<NotificationsView {...props} />);
  expect(render({})).toContain('Loading notifications');
  expect(render({ items: [] })).toContain('No notifications yet');
  expect(render({ error: 'network_error', onRetry: () => {} })).toContain('Could not connect. Check your connection and try again.');
  expect(render({ error: 'unknown', onRetry: () => {} })).toContain('Could not load notifications');
});

test('lists each kind with its text and route, marks unread, and offers mark all and load more', () => {
  const html = renderToStaticMarkup(<NotificationsView unread={2} hasMore items={[
    { ...base, id: '1', kind: 'application', path: '/jobs/j1/applicants', params: { job_title: 'Set out tables' } },
    { ...base, id: '2', kind: 'hire', path: '/bookings/b1', params: { job_title: 'Mow lawn' } },
    { ...base, id: '3', kind: 'payment', path: '/bookings/b1', params: {}, read_at: '2026-12-11T12:00:00Z' },
    { ...base, id: '4', kind: 'message', path: '/chats/a1', params: { job_title: 'Paint' } },
  ]} />);
  for (const content of ['Someone applied for Set out tables.', 'You were hired for Mow lawn', 'Payment confirmed',
    '/jobs/j1/applicants', '/bookings/b1', '/chats/a1', 'Mark all as read', 'Load more', 'Unread:']) expect(html).toContain(content);
  expect(html.match(/Unread:/g)).toHaveLength(3);
  expect(renderToStaticMarkup(<NotificationsView unread={0} items={[]} />)).not.toContain('Mark all as read');
});

test('the bell shows the unread count and links to the list', () => {
  const html = renderToStaticMarkup(<BellLink unread={3} />);
  expect(html).toContain('href="/notifications"');
  expect(html).toContain('Notifications, 3 unread');
  expect(renderToStaticMarkup(<BellLink unread={0} />)).toContain('aria-label="Notifications"');
  expect(renderToStaticMarkup(<BellLink unread={250} />)).toContain('99+');
});

test('a poll replaces older pages and Load more uses the refreshed cursor', async () => {
  const notice = (id: string) => ({ ...base, id, kind: 'hire' as const, path: `/bookings/${id}`, params: { job_title: id } });
  const list = vi.mocked(listNotifications);
  list.mockResolvedValueOnce({ notifications: [notice('first')], unread: 2, next_cursor: 'first-cursor' })
    .mockResolvedValueOnce({ notifications: [notice('older')], unread: 2, next_cursor: null })
    .mockResolvedValueOnce({ notifications: [notice('fresh')], unread: 3, next_cursor: 'fresh-cursor' })
    .mockResolvedValueOnce({ notifications: [notice('first'), notice('older')], unread: 3, next_cursor: null });
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const loadMore = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Load more');
  const rows = () => [...container.querySelectorAll('li a')].map((link) => link.getAttribute('href'));
  try {
    await act(async () => root.render(<Notifications />));
    await act(async () => {
      loadMore()!.click();
      loadMore()!.click();
    });
    expect(list.mock.calls.filter(([, cursor]) => cursor === 'first-cursor')).toHaveLength(1);
    expect(rows()).toEqual(['/bookings/first', '/bookings/older']);

    await act(async () => vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLL_SECONDS * 1000));
    expect(rows()).toEqual(['/bookings/fresh']);
    await act(async () => loadMore()!.click());
    expect(list).toHaveBeenLastCalledWith(expect.anything(), 'fresh-cursor');
    expect(rows()).toEqual(['/bookings/fresh', '/bookings/first', '/bookings/older']);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test('titles are in the text face: label when unread, body when read', () => {
  const view = document.createElement('div');
  view.innerHTML = renderToStaticMarkup(<NotificationsView items={[
    { ...base, id: '1', kind: 'hire', path: '/bookings/b1', params: { job_title: 'Mow lawn' } },
    { ...base, id: '2', kind: 'payment', path: '/bookings/b2', params: {}, read_at: '2026-12-11T12:00:00Z' },
  ]} />);
  const titles = [...view.querySelectorAll('strong')].map(({ style }) => [style.fontSize, style.fontWeight, style.fontFamily]);
  expect(titles).toEqual([['0.875rem', '600', ''], ['0.875rem', '400', '']]);
});
