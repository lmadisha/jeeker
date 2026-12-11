// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { ChatsView } from './Chats';
import { ChatThreadView } from './ChatThread';

test('lists personal and job labels and shows loading, empty and offline states', () => {
  const render = (props: Parameters<typeof ChatsView>[0]) => renderToStaticMarkup(<ChatsView {...props} />);
  expect(render({})).toContain('Loading messages');
  expect(render({ threads: [] })).toContain('No conversations yet');
  expect(render({ error: 'network_error', onRetry: () => {} })).toContain('Check your connection');
  const html = render({ threads: [{
    application_id: 'application', job: { id: 'job', title: 'Set out tables' },
    other: { id: 'worker', first_name: 'Lebo', photo_url: null },
    last_message: { body: 'Hi there', sender_id: 'worker', created_at: '2026-12-11T11:00:00Z' },
    writable: true,
  }] });
  for (const content of ['Lebo', 'Set out tables', 'Hi there', '/chats/application', '<time']) expect(html).toContain(content);
});

test('thread renders plain text, an empty disabled composer and a read-only banner', () => {
  const render = (writable: boolean) => renderToStaticMarkup(<ChatThreadView
    value="" writable={writable} messages={[{ id: 'id', sender_id: 'me', body: '<b>hello</b>', created_at: '2026-12-11T11:00:00Z' }]}
    me="me"
  />);
  expect(render(true)).toContain('&lt;b&gt;hello&lt;/b&gt;');
  expect(render(true)).toMatch(/<button[^>]*disabled[^>]*>Send/);
  expect(render(false)).toContain('This conversation is read-only');
  expect(render(false)).not.toContain('<textarea');
});
