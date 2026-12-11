// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { BellLink, NotificationsView } from './Notifications';

const base = { read_at: null, created_at: '2026-12-11T11:00:00Z' };

test('shows loading, empty, offline and error states', () => {
  const render = (props: Parameters<typeof NotificationsView>[0]) => renderToStaticMarkup(<NotificationsView {...props} />);
  expect(render({})).toContain('Loading notifications');
  expect(render({ items: [] })).toContain('No notifications yet');
  expect(render({ error: 'network_error', onRetry: () => {} })).toContain('You are offline');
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
