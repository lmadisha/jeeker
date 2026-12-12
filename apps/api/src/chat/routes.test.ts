import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { ChatMessage, ChatThreadSummary } from '@jeeker/shared';
import { expect, test } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { InMemoryJobRepository } from '../jobs/job.repository.fake';
import { InMemoryNotificationRepository } from '../notifications/notification.repository.fake';
import { createApiServer } from '../server';
import { InMemoryChatRepository } from './chat.repository.fake';

const applicationId = '00000000-0000-4000-8000-000000000123';

test('only chat parties exchange and page messages, with private, idempotent writes', async () => {
  const users = new InMemoryUserRepository(['client', 'worker', 'stranger', 'staff'].map((id) => ({
    id, firstName: id, types: id === 'staff' ? [] : [id === 'worker' ? 'worker' : 'client'],
    idVerified: true, suspended: false, detailsComplete: true, hasPayoutAccount: false,
    adminLevel: id === 'staff' ? 'support' : null,
  })));
  const jobs = new InMemoryJobRepository();
  const job = await jobs.create('client', {
    category_id: 'category', title: 'Set out tables', description: 'Tables',
    starts_at: '2030-01-01T12:00:00Z', location: { lat: 0, lng: 0 }, address: 'Private address',
    price_cents: 1000, currency: 'ZAR', workers_needed: 1, status: 'open',
  });
  jobs.applications.push({ id: applicationId, job_id: job.id, worker_id: 'worker', status: 'pending', created_at: job.created_at });
  const notifications = new InMemoryNotificationRepository();
  const chats = new InMemoryChatRepository(jobs, users, notifications);
  const server = createApiServer({
    users, jobs, chats, notifications,
    auth: new FakeAuthAdapter({ client: 'client', worker: 'worker', stranger: 'stranger', staff: 'staff' }),
  }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const thread = '/v1/threads/' + applicationId + '/messages';
    async function call(path: string, token?: string, body?: string, key?: string) {
      const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(token && { Authorization: 'Bearer ' + token }),
          ...(key && { 'Idempotency-Key': key }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify({ body }),
      });
      return { status: response.status, json: await response.json() as { message: ChatMessage; threads: ChatThreadSummary[] }, cache: response.headers.get('cache-control') };
    }
    expect(await call('/v1/threads', 'client')).toMatchObject({ status: 200, cache: 'no-store', json: { threads: [{
      application_id: applicationId, job: { id: job.id, title: job.title },
      other: { id: 'worker', first_name: 'worker', photo_url: null }, last_message: null, writable: true,
    }] } });
    expect((await call('/v1/threads', 'worker')).json).toEqual({ threads: [] });
    expect((await call(thread, 'worker')).json).toEqual({ messages: [], writable: true, other_id: 'client' });
    expect((await call(thread + '?after=2026-02-31T12:00:00Z', 'worker')).status).toBe(422);
    expect((await call(thread + '?after=' + applicationId, 'worker')).status).toBe(422);
    expect((await call(thread)).status).toBe(401);
    for (const token of ['stranger', 'staff']) {
      expect(await call(thread, token)).toMatchObject({ status: 404, json: { error: { code: 'not_found' } } });
      expect((await call(thread, token, 'Hello', 'foreign')).status).toBe(404);
    }
    expect((await call('/v1/threads/bad/messages', 'client')).status).toBe(404);
    expect((await call(thread, 'client', 'Hello')).status).toBe(422);
    expect((await call(thread, 'client', '   ', 'empty')).status).toBe(422);
    expect((await call(thread, 'client', 'x'.repeat(2001), 'long')).status).toBe(422);
    const first = await call(thread, 'client', '  Hello  ', 'first');
    expect(first).toMatchObject({ status: 201, json: { message: { body: 'Hello', sender_id: 'client' } } });
    expect(await call(thread, 'client', '  Hello  ', 'first')).toEqual(first);
    expect((await call(thread, 'client', 'Different', 'first')).status).toBe(409);
    expect((await call(thread, 'worker', 'Hi there', 'reply')).status).toBe(201);
    const path = `/chats/${applicationId}`;
    const notice = { kind: 'message', path, read_at: null };
    expect(await call('/v1/notifications', 'worker')).toMatchObject({
      status: 200, json: { notifications: [notice], unread: 1 },
    });
    for (const after of [first.json.message.id, first.json.message.created_at]) {
      expect((await call(thread + '?after=' + encodeURIComponent(after), 'client')).json).toMatchObject({
        messages: [{ body: 'Hi there', sender_id: 'worker' }], writable: true,
      });
    }
    expect((await call('/v1/threads', 'worker')).json.threads[0]).toEqual({
      application_id: applicationId, job: { id: job.id, title: job.title },
      other: { id: 'client', first_name: 'client', photo_url: null },
      last_message: { body: 'Hi there', sender_id: 'worker', created_at: expect.any(String) }, writable: true,
    });
    expect(await call('/v1/notifications', 'worker')).toMatchObject({ json: { unread: 1 } });
    expect((await call(thread, 'worker')).status).toBe(200);
    expect(await call('/v1/notifications', 'worker')).toMatchObject({
      json: { notifications: [{ ...notice, read_at: expect.any(String) }], unread: 0 },
    });
    expect((await call(thread, 'client', 'One more', 'next')).status).toBe(201);
    expect(await call('/v1/notifications', 'worker')).toMatchObject({
      json: { notifications: [notice, { ...notice, read_at: expect.any(String) }], unread: 1 },
    });
    jobs.applications[0]!.status = 'rejected';
    expect((await call(thread, 'worker')).json).toMatchObject({
      writable: false, messages: [{ body: 'Hello' }, { body: 'Hi there' }, { body: 'One more' }],
    });
    expect(await call(thread, 'client', 'Again', 'closed')).toMatchObject({ status: 409, json: { error: { code: 'thread_closed' } } });
    (await users.findById('worker'))!.suspended = true;
    expect((await call(thread, 'worker')).status).toBe(403);
  } finally {
    server.close();
  }
});

test('FR-02 an unverified user is refused chat with id_not_verified', async () => {
  const users = new InMemoryUserRepository([{
    id: 'newbie', firstName: 'newbie', types: ['client'], idVerified: false, suspended: false,
    detailsComplete: true, hasPayoutAccount: false, adminLevel: null,
  }]);
  const server = createApiServer({
    users, jobs: new InMemoryJobRepository(), notifications: new InMemoryNotificationRepository(),
    chats: new InMemoryChatRepository(new InMemoryJobRepository(), users, new InMemoryNotificationRepository()),
    auth: new FakeAuthAdapter({ newbie: 'newbie' }),
  }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const headers = { Authorization: 'Bearer newbie', 'Content-Type': 'application/json', 'Idempotency-Key': 'k1' };
    for (const [path, method] of [['/v1/threads', 'GET'], ['/v1/threads/' + applicationId + '/messages', 'POST']] as const) {
      const response = await fetch(base + path, { method, headers, body: method === 'POST' ? '{"body":"hi"}' : undefined });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: 'id_not_verified', details: { permission: 'chat.use' } } });
    }
  } finally {
    server.close();
  }
});
